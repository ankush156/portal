"""
Database functions for the mock_tests feature.
"""
import uuid


def get_all_mock_tests(conn):
    """
    Returns a summary list of all mock tests, including the subject name,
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
                MAX(ta.attempt_id) AS latest_attempt_id,
                MAX(t.test_id) AS latest_test_id
            FROM mock_tests mt
            JOIN subjects s ON mt.subject_id = s.subject_id
            LEFT JOIN tests t ON t.mock_test_id = mt.mock_test_id
            LEFT JOIN test_attempts ta ON ta.test_id = t.test_id AND ta.user_id = 1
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
        conn.commit()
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
        conn.commit()
    finally:
        cursor.close()
