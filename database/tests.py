"""
Write and read path for the tests and test_questions tables.

create_test          — generates a UUID, persists the generation scope,
                       and returns the test_id string.
insert_test_questions — snapshots the exact question set (with sequence)
                       so the attempt can always reconstruct what the
                       user saw, even if the questions table changes later.
get_test_questions   — fetches the ordered question set for a given test_id,
                       used by GET /api/tests/{test_id} to serve the test
                       page without relying on sessionStorage.
get_attempt_count    — returns how many completed attempts exist for a
                       (test_id, user_id) pair, used to compute nextAttemptNo.
"""

import uuid


def create_test(conn, subject_id, sub_subject_id, topic_id, sub_topic_id, question_count, mock_test_id=None):
    """
    Generates a UUID test_id, inserts a row into `tests`, and returns
    the UUID string. Using UUID (vs INT) makes the test_id safe to
    expose in the URL without leaking sequential information.
    """

    test_id = str(uuid.uuid4())

    cursor = conn.cursor()

    try:
        cursor.execute(
            """
            INSERT INTO tests (
                test_id, subject_id, sub_subject_id, topic_id,
                sub_topic_id, question_count, mock_test_id
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            (test_id, subject_id, sub_subject_id, topic_id, sub_topic_id, question_count, mock_test_id),
        )


        return test_id

    finally:
        cursor.close()


def insert_test_questions(conn, test_id, question_ids):
    """
    Snapshots the question set for a test.

    question_ids — ordered list of question_id strings as returned by
        get_random_questions(). The position in the list becomes the
        `sequence` value (1-indexed), so the test page can always
        render questions in the same order.
    """

    cursor = conn.cursor()

    try:
        rows = [
            (test_id, question_id, seq + 1)
            for seq, question_id in enumerate(question_ids)
        ]

        cursor.executemany(
            """
            INSERT INTO test_questions (test_id, question_id, sequence)
            VALUES (%s, %s, %s)
            """,
            rows,
        )


    finally:
        cursor.close()


def get_test_questions(conn, test_id, user_id=1):
    """
    Returns the full question rows for a test, joined from the
    test_questions snapshot and the questions table, ordered by
    sequence so the test page always shows the same order.

    Returns an empty list if the test_id doesn't exist.
    """

    cursor = conn.cursor(dictionary=True)

    try:
        cursor.execute(
            """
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
                q.user_added_explanation,
                q.user_added_explanation_updated_at,
                q.user_given_rating,
                q.user_given_rating_updated_at,
                q.source,
                q.asked_in,
                q.is_active,
                (rq.report_id IS NOT NULL) AS is_reported
            FROM test_questions tq
            JOIN questions q ON tq.question_id = q.question_id
            LEFT JOIN reported_questions rq ON q.question_id = rq.question_id AND rq.user_id = %s AND rq.status = 'pending'
            WHERE tq.test_id = %s
            ORDER BY tq.sequence
            """,
            (user_id, test_id),
        )

        questions = cursor.fetchall()
        for q in questions:
            if not q.get("is_active", True):
                q["question"] = "This question has been removed."
                q["option_a"] = "-"
                q["option_b"] = "-"
                q["option_c"] = "-"
                q["option_d"] = "-"
                q["correct_answer"] = ""
                q["explanation"] = "N/A"
                q["content_json"] = None
                q["options_json"] = None
                q["explanation_json"] = None
        return questions

    finally:
        cursor.close()


def get_attempt_count(conn, test_id, user_id=1):
    """
    Returns the number of completed attempts for the given
    (test_id, user_id) pair. The caller adds 1 to get nextAttemptNo.
    """

    cursor = conn.cursor()

    try:
        cursor.execute(
            """
            SELECT COUNT(*)
            FROM test_attempts
            WHERE test_id = %s AND user_id = %s
            """,
            (test_id, user_id),
        )

        return cursor.fetchone()[0]

    finally:
        cursor.close()
