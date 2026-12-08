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
    exclude_question_ids=None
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
              {exclude_clause}
            GROUP BY q.question_id
            ORDER BY min_correct ASC, q.score ASC
            LIMIT %s
        """

        cursor.execute(query, params)
        return cursor.fetchall()

    finally:
        cursor.close()
