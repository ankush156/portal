"""
Read access for pulling questions for the Revision feature.
"""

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

    if filter_column is None:
        raise ValueError(
            "At least one of subject_id, sub_subject_id, topic_id, "
            "or sub_topic_id must be provided."
        )

    cursor = conn.cursor(dictionary=True)

    try:
        # We need to find questions attempted by the user in the timeframe,
        # that match the hierarchy filter.
        # We also want to order them so that 'wrong' questions come first.
        # MIN(CAST(taa.is_correct AS UNSIGNED)) is 0 if any attempt was wrong, 1 if all were right.
        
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
                q.source,
                q.asked_in,
                MIN(CAST(taa.is_correct AS UNSIGNED)) as min_correct
            FROM test_attempts ta
            JOIN test_attempt_answers taa ON ta.attempt_id = taa.attempt_id
            JOIN questions q ON q.question_id = taa.question_id
            WHERE ta.user_id = %s
              AND ta.started_at >= %s
              AND ta.started_at <= %s
              AND q.{filter_column} = %s
            GROUP BY q.question_id
            ORDER BY min_correct ASC, RAND()
            LIMIT %s
        """

        cursor.execute(query, (user_id, start_date, end_date, filter_value, limit))
        return cursor.fetchall()

    finally:
        cursor.close()
