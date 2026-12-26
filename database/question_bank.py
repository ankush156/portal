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


from database.database import is_postgres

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
    difficulty=None,
    rating=None,
    asked_in=None,
    source=None,
    history=None,
    popularity=None,
    user_id=1,
    allow_all=False,
    count_only=False,
):
    """
    Returns up to `limit` random questions matching the most
    specific hierarchy level provided, plus any optional advanced filters.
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

    if filter_column is None and not allow_all:
        raise ValueError(
            "At least one of subject_id, sub_subject_id, topic_id, "
            "or sub_topic_id must be provided."
        )

    # Dynamic query building
    where_clauses = ["is_active = TRUE"]
    params = []
    if filter_column:
        where_clauses.append(f"{filter_column} = %s"); params.append(filter_value)

    if difficulty == "easy":
        where_clauses.append("score > 85")
    elif difficulty == "medium":
        where_clauses.append("score >= 70 AND score <= 85")
    elif difficulty == "hard":
        where_clauses.append("score < 70")

    if rating == "easy":
        where_clauses.append("user_given_rating < 40")
    elif rating == "medium":
        where_clauses.append("user_given_rating >= 40 AND user_given_rating <= 75")
    elif rating == "hard":
        where_clauses.append("user_given_rating > 75")

    if asked_in:
        where_clauses.append("asked_in = %s")
        params.append(asked_in)

    if source:
        where_clauses.append("source = %s")
        params.append(source)

    if history == "unattempted":
        where_clauses.append(
            "question_id NOT IN (SELECT taa.question_id FROM test_attempt_answers taa JOIN test_attempts ta ON taa.attempt_id = ta.attempt_id WHERE ta.user_id = %s)"
        )
        params.append(user_id)
    elif history == "mistakes":
        where_clauses.append(
            "question_id IN (SELECT taa.question_id FROM test_attempt_answers taa JOIN test_attempts ta ON taa.attempt_id = ta.attempt_id WHERE ta.user_id = %s AND taa.is_correct IS FALSE)"
        )
        params.append(user_id)
    elif history == "watch_out":
        where_clauses.append(
            "question_id IN (SELECT taa.question_id FROM test_attempt_answers taa JOIN test_attempts ta ON taa.attempt_id = ta.attempt_id WHERE ta.user_id = %s AND taa.is_watch_out IS TRUE)"
        )
        params.append(user_id)

    rand_fn = "RANDOM()" if is_postgres(conn) else "RAND()"
    order_clause = rand_fn
    if popularity == "most_attempted":
        order_clause = f"attempt_count DESC, {rand_fn}"
    elif popularity == "least_attempted":
        order_clause = f"attempt_count ASC, {rand_fn}"

    where_sql = " AND ".join(where_clauses)
    if not count_only: params.append(limit)

    cursor = conn.cursor(dictionary=True)
    try:
        if count_only:
            cursor.execute(f"SELECT COUNT(*) AS count FROM questions WHERE {where_sql}",tuple(params))
            return int(cursor.fetchone()["count"])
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
                question_type,
                content_json,
                options_json,
                explanation_json,
                source,
                asked_in
            FROM questions
            WHERE {where_sql}
            ORDER BY {order_clause}
            LIMIT %s
        """
        cursor.execute(query, tuple(params))
        return cursor.fetchall()
    finally:
        cursor.close()