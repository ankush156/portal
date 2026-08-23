"""
Database functions for the mock_tests feature.
"""
import uuid


def get_all_mock_tests(conn):
    """
    Returns a summary list of all active mock tests, including the subject name,
    attempt count, and the latest attempt_id (for Analysis button).
    """
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute("""
            SELECT
                mt.mock_test_id,
                mt.mock_name,
                mt.category,
                mt.total_questions,
                mt.created_at,
                s.name AS subject_name,
                COUNT(ta.attempt_id) AS attempt_count,
                (
                    SELECT ta2.attempt_id
                    FROM test_attempts ta2
                    JOIN tests t2 ON t2.test_id = ta2.test_id
                    WHERE t2.mock_test_id = mt.mock_test_id AND ta2.user_id = 1
                    ORDER BY ta2.started_at DESC
                    LIMIT 1
                ) AS latest_attempt_id,
                (
                    SELECT t2.test_id
                    FROM tests t2
                    JOIN test_attempts ta2 ON t2.test_id = ta2.test_id
                    WHERE t2.mock_test_id = mt.mock_test_id AND ta2.user_id = 1
                    ORDER BY ta2.started_at DESC
                    LIMIT 1
                ) AS latest_test_id
            FROM mock_tests mt
            JOIN subjects s ON mt.subject_id = s.subject_id
            LEFT JOIN tests t ON t.mock_test_id = mt.mock_test_id
            LEFT JOIN test_attempts ta ON ta.test_id = t.test_id AND ta.user_id = 1
            WHERE mt.is_active = TRUE
            GROUP BY mt.mock_test_id, mt.mock_name, mt.category,
                     mt.total_questions, mt.created_at, s.name
            ORDER BY mt.created_at DESC
        """)
        return cursor.fetchall()
    finally:
        cursor.close()


def get_mock_test_question_ids(conn, mock_test_id):
    """
    Returns ordered list of question_ids for a given mock test.
    """
    cursor = conn.cursor()
    try:
        cursor.execute("""
            SELECT question_id
            FROM mock_test_questions
            WHERE mock_test_id = %s
            ORDER BY sequence
        """, (mock_test_id,))
        return [row[0] for row in cursor.fetchall()]
    finally:
        cursor.close()


def insert_mock_test(conn, mock_name, category, subject_id, total_questions):
    """
    Inserts a mock test record and returns its mock_test_id.
    """
    mock_test_id = str(uuid.uuid4())
    cursor = conn.cursor()
    try:
        cursor.execute("""
            INSERT INTO mock_tests (mock_test_id, mock_name, category, subject_id, total_questions)
            VALUES (%s, %s, %s, %s, %s)
        """, (mock_test_id, mock_name, category, subject_id, total_questions))
        return mock_test_id
    finally:
        cursor.close()


def link_mock_test_questions(conn, mock_test_id, question_ids):
    """
    Inserts rows into mock_test_questions to link questions (in order) to a mock test.
    """
    cursor = conn.cursor()
    try:
        rows = [(mock_test_id, qid, seq + 1) for seq, qid in enumerate(question_ids)]
        cursor.executemany("""
            INSERT INTO mock_test_questions (mock_test_id, question_id, sequence)
            VALUES (%s, %s, %s)
        """, rows)
    finally:
        cursor.close()


def delete_mock_test(conn, mock_test_id):
    """
    Smart delete:
    - If the mock test has no attempts → hard delete (remove all linked data).
    - If it has attempts → soft delete (set is_active = FALSE to preserve history).
    Questions in the `questions` table are always preserved.
    """
    cursor = conn.cursor()
    try:
        # Check if any attempts exist for this mock test
        cursor.execute("""
            SELECT COUNT(ta.attempt_id)
            FROM tests t
            JOIN test_attempts ta ON ta.test_id = t.test_id
            WHERE t.mock_test_id = %s
        """, (mock_test_id,))
        attempt_count = cursor.fetchone()[0]

        if attempt_count > 0:
            # Soft delete — just hide it
            cursor.execute(
                "UPDATE mock_tests SET is_active = FALSE WHERE mock_test_id = %s",
                (mock_test_id,)
            )
        else:
            # Hard delete — remove all linked data (questions stay in DB)
            cursor.execute(
                "DELETE FROM mock_test_questions WHERE mock_test_id = %s",
                (mock_test_id,)
            )
            # Delete test_questions rows for linked test sessions
            cursor.execute("""
                DELETE tq FROM test_questions tq
                JOIN tests t ON tq.test_id = t.test_id
                WHERE t.mock_test_id = %s
            """, (mock_test_id,))
            # Delete the test sessions
            cursor.execute(
                "DELETE FROM tests WHERE mock_test_id = %s",
                (mock_test_id,)
            )
            # Delete the mock test itself
            cursor.execute(
                "DELETE FROM mock_tests WHERE mock_test_id = %s",
                (mock_test_id,)
            )

        return attempt_count > 0  # True = soft deleted, False = hard deleted
    finally:
        cursor.close()
