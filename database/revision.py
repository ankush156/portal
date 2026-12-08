"""
Read access for pulling questions for the Revision feature.
"""

from database.database import is_postgres

_FILTER_COLUMNS_BY_SPECIFICITY = [
    "sub_topic_id",
    "topic_id",
    "sub_subject_id",
    "subject_id",
]

def get_revision_questions(
    conn,
    user_id,
    start_date,
    end_date,
    subject_id=None,
    sub_subject_id=None,
    topic_id=None,
    sub_topic_id=None,
    limit=20,
    exclude_question_ids=None,
    focus_mode="mistakes_first",
):
    """
    Returns up to `limit` revision questions for a user.
    Prioritizes questions they got wrong in the given timeframe.
    """

    provided = {
        "sub_topic_id": sub_topic_id,
        "topic_id": topic_id,
        "sub_subject_id": sub_subject_id,
        "subject_id": subject_id,
    }

    filter_column = None
    filter_value = None

    for column in _FILTER_COLUMNS_BY_SPECIFICITY:
        if provided[column] is not None:
            filter_column = column
            filter_value = provided[column]
            break

    # filter_column may remain None if no hierarchy was selected — that's OK,
    # we will simply fetch all questions from the timeframe.

    cursor = conn.cursor(dictionary=True)

    try:
        # We need to find questions attempted by the user in the timeframe,
        # that match the hierarchy filter.
        # We also want to order them so that 'wrong' questions come first.
        # MIN(CAST(taa.is_correct AS UNSIGNED)) is 0 if any attempt was wrong, 1 if all were right.
        
        exclude_clause = ""
        params = [user_id, start_date, end_date]
        
        # Only add the hierarchy filter if one was provided
        hierarchy_clause = ""
        if filter_column is not None:
            hierarchy_clause = f"AND q.{filter_column} = %s"
            params.append(filter_value)
        
        if exclude_question_ids:
            placeholders = ", ".join(["%s"] * len(exclude_question_ids))
            exclude_clause = f"AND q.question_id NOT IN ({placeholders})"
            params.extend(exclude_question_ids)

        focus_clause = ""
        if focus_mode == "only_wrong":
            focus_clause = "AND taa.is_correct IS FALSE AND taa.selected_answer IS NOT NULL"
        elif focus_mode == "watch_out":
            focus_clause = "AND taa.is_watch_out IS TRUE"

        params.append(limit)

        min_expr = (
            "MIN(taa.is_correct::int)"
            if is_postgres(conn)
            else "MIN(CAST(taa.is_correct AS UNSIGNED))"
        )

        query = f"""
            SELECT
                q.question_id,
                q.subject_id,
                q.sub_subject_id,
                q.topic_id,
                q.sub_topic_id,
                q.question,
                q.option_a,
                q.option_b,
                q.option_c,
                q.option_d,
                q.correct_answer,
                q.explanation,
                q.question_type,
                q.content_json,
                q.options_json,
                q.explanation_json,
                q.source,
                q.asked_in,
                q.score,
                {min_expr} as min_correct
            FROM test_attempts ta
            JOIN test_attempt_answers taa ON ta.attempt_id = taa.attempt_id
            JOIN questions q ON q.question_id = taa.question_id
            WHERE ta.user_id = %s
              AND ta.started_at >= %s
              AND ta.started_at <= %s
              {hierarchy_clause}
              {focus_clause}
              {exclude_clause}
            GROUP BY q.question_id
            ORDER BY min_correct ASC, q.score ASC
            LIMIT %s
        """

        cursor.execute(query, params)
        return cursor.fetchall()

    finally:
        cursor.close()


def get_revision_summary(
    conn,
    user_id: int,
    start_date: str,
    end_date: str,
    subject_id=None,
    sub_subject_id=None,
    topic_id=None,
    sub_topic_id=None,
    focus_mode="mistakes_first",
):
    provided = {
        "sub_topic_id": sub_topic_id,
        "topic_id": topic_id,
        "sub_subject_id": sub_subject_id,
        "subject_id": subject_id,
    }
    filter_column = None
    filter_value = None
    for column in _FILTER_COLUMNS_BY_SPECIFICITY:
        if provided[column] is not None:
            filter_column = column
            filter_value = provided[column]
            break

    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            """
            SELECT
                COUNT(DISTINCT CASE WHEN taa.is_correct IS FALSE AND taa.selected_answer IS NOT NULL THEN taa.question_id END) AS mistakes_pending,
                COUNT(DISTINCT CASE WHEN taa.is_watch_out IS TRUE THEN taa.question_id END) AS watch_out_count
            FROM test_attempts ta
            JOIN test_attempt_answers taa ON ta.attempt_id = taa.attempt_id
            WHERE ta.user_id = %s
            """,
            (user_id,),
        )
        totals = cursor.fetchone() or {}

        params = [user_id, start_date, end_date]
        hierarchy_clause = ""
        if filter_column is not None:
            hierarchy_clause = f"AND q.{filter_column} = %s"
            params.append(filter_value)

        focus_clause = ""
        if focus_mode == "only_wrong":
            focus_clause = "AND taa.is_correct IS FALSE AND taa.selected_answer IS NOT NULL"
        elif focus_mode == "watch_out":
            focus_clause = "AND taa.is_watch_out IS TRUE"

        cursor.execute(
            f"""
            SELECT COUNT(DISTINCT q.question_id) AS ready_count
            FROM test_attempts ta
            JOIN test_attempt_answers taa ON ta.attempt_id = taa.attempt_id
            JOIN questions q ON q.question_id = taa.question_id
            WHERE ta.user_id = %s
              AND ta.started_at >= %s
              AND ta.started_at <= %s
              {hierarchy_clause}
              {focus_clause}
            """,
            params,
        )
        ready_row = cursor.fetchone() or {}

        cursor.execute(
            """
            SELECT
                q.subject_id,
                q.sub_subject_id,
                q.topic_id,
                t.name AS topic_name,
                s.name AS subject_name,
                COUNT(DISTINCT CASE WHEN taa.is_correct IS FALSE AND taa.selected_answer IS NOT NULL THEN q.question_id END) AS mistake_count,
                ROUND(
                    SUM(CASE WHEN taa.is_correct IS TRUE THEN 1 ELSE 0 END) * 100.0
                    / NULLIF(COUNT(taa.question_id), 0)
                ) AS accuracy
            FROM test_attempts ta
            JOIN test_attempt_answers taa ON ta.attempt_id = taa.attempt_id
            JOIN questions q ON q.question_id = taa.question_id
            JOIN subjects s ON q.subject_id = s.subject_id
            JOIN topics t ON q.topic_id = t.topic_id
            WHERE ta.user_id = %s AND taa.selected_answer IS NOT NULL
            GROUP BY q.subject_id, q.sub_subject_id, q.topic_id, t.name, s.name
            HAVING COUNT(DISTINCT CASE WHEN taa.is_correct IS FALSE AND taa.selected_answer IS NOT NULL THEN q.question_id END) > 0
            ORDER BY mistake_count DESC, accuracy ASC
            LIMIT 4
            """,
            (user_id,),
        )
        top_topics = cursor.fetchall()
        for row in top_topics:
            row["mistake_count"] = int(row.get("mistake_count") or 0)
            row["accuracy"] = int(row.get("accuracy") or 0)

        return {
            "mistakes_pending": int(totals.get("mistakes_pending") or 0),
            "watch_out_count": int(totals.get("watch_out_count") or 0),
            "ready_count": int(ready_row.get("ready_count") or 0),
            "top_mistake_topics": top_topics,
        }
    finally:
        cursor.close()
