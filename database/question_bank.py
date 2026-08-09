"""
Read access for pulling actual question rows to build a
generated test - as opposed to hierarchy.py, which only reads
the taxonomy (subjects/sub-subjects/topics/sub-topics) used to
populate the selection dropdowns.

Kept as its own file rather than folded into hierarchy.py or
models.py since it's a distinct concern: this is about fetching
`questions` rows for test-taking, not about the taxonomy tree or
the import pipeline's write path.
"""


# The only four columns a test can be filtered by, in order of
# specificity. Used as a whitelist below - never build this from
# user input directly, only ever pick one of these four fixed
# strings, so there's no SQL injection risk in the f-string.
_FILTER_COLUMNS_BY_SPECIFICITY = [
    "sub_topic_id",
    "topic_id",
    "sub_subject_id",
    "subject_id",
]


def get_random_questions(
    conn,
    subject_id=None,
    sub_subject_id=None,
    topic_id=None,
    sub_topic_id=None,
    limit=20,
):
    """
    Returns up to `limit` random questions matching the most
    specific hierarchy level provided.

    Only ONE filter is applied - whichever of sub_topic_id /
    topic_id / sub_subject_id / subject_id is the most specific
    non-None value. E.g. if both subject_id and sub_topic_id are
    given, sub_topic_id wins and subject_id is ignored, since a
    sub-topic is fully contained within its subject anyway.

    If fewer than `limit` questions exist for the selected level,
    all of them are returned - LIMIT naturally caps at whatever's
    available, no separate COUNT(*) needed.

    Raises ValueError if none of the four IDs are provided, since
    an unfiltered "random questions from the entire question bank"
    query is not a supported use case here.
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
        query = f"""
            SELECT
                question_id,
                subject_id,
                sub_subject_id,
                topic_id,
                sub_topic_id,
                question,
                option_a,
                option_b,
                option_c,
                option_d,
                correct_answer,
                explanation,
                source,
                asked_in
            FROM questions
            WHERE {filter_column} = %s
            ORDER BY RAND()
            LIMIT %s
        """

        cursor.execute(query, (filter_value, limit))
        return cursor.fetchall()

    finally:
        cursor.close()