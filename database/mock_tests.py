"""
Database functions for the mock_tests feature.
"""
import uuid

from database.database import bulk_execute_values


def get_all_mock_tests(conn, user_id=1):
    """
    Returns a summary list of all active mock tests accessible to `user_id`,
    including the subject name, attempt count, and latest attempt_id.
    """
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute("""
            SELECT
                mt.mock_test_id, mt.collection_id,
                mt.mock_name,
                mt.category,
                mt.total_questions,
                mt.created_at,
                s.name AS subject_name,
                COUNT(ta.attempt_id) AS attempt_count,
                la.latest_attempt_id,
                la.latest_test_id,
                la.latest_score,
                la.latest_accuracy,
                la.latest_answered_count,
                la.latest_started_at
            FROM mock_tests mt
            JOIN subjects s ON mt.subject_id = s.subject_id
            LEFT JOIN tests t ON t.mock_test_id = mt.mock_test_id
            LEFT JOIN test_attempts ta ON ta.test_id = t.test_id AND ta.user_id = %s
            LEFT JOIN LATERAL (
                SELECT
                    ta2.attempt_id AS latest_attempt_id,
                    t2.test_id AS latest_test_id,
                    ta2.score AS latest_score,
                    ta2.accuracy AS latest_accuracy,
                    (COALESCE(ta2.correct_count, 0) + COALESCE(ta2.incorrect_count, 0)) AS latest_answered_count,
                    ta2.started_at AS latest_started_at
                FROM test_attempts ta2
                JOIN tests t2 ON t2.test_id = ta2.test_id
                WHERE t2.mock_test_id = mt.mock_test_id AND ta2.user_id = %s
                ORDER BY ta2.started_at DESC
                LIMIT 1
            ) la ON TRUE
            JOIN mock_collections mc ON mc.id=mt.collection_id AND mc.active
            WHERE mt.is_active AND (mc.owner_id=%s OR EXISTS (
                SELECT 1 FROM mock_collection_members mm WHERE mm.collection_id=mc.id
                AND mm.user_id=%s AND mm.role IN ('admin','member')))
            GROUP BY mt.mock_test_id, mt.mock_name, mt.category,
                     mt.total_questions, mt.created_at, s.name,
                     la.latest_attempt_id, la.latest_test_id, la.latest_score,
                     la.latest_accuracy, la.latest_answered_count, la.latest_started_at
            ORDER BY mt.created_at DESC
        """, (user_id, user_id, user_id, user_id))
        return cursor.fetchall()
    finally:
        cursor.close()


def get_mock_test_question_ids(conn, mock_test_id, user_id=None):
    """
    Returns ordered list of question_ids for a given mock test.
    When user_id is provided, verifies ownership.
    """
    cursor = conn.cursor()
    try:
        if user_id is not None:
            cursor.execute("""
                SELECT mtq.question_id
                FROM mock_test_questions mtq
                JOIN mock_tests mt ON mtq.mock_test_id = mt.mock_test_id
                WHERE mtq.mock_test_id = %s AND mt.user_id = %s
                ORDER BY mtq.sequence
            """, (mock_test_id, user_id))
        else:
            cursor.execute("""
                SELECT question_id
                FROM mock_test_questions
                WHERE mock_test_id = %s
                ORDER BY sequence
            """, (mock_test_id,))
        return [row[0] for row in cursor.fetchall()]
    finally:
        cursor.close()


def insert_mock_test(conn, mock_name, category, subject_id, total_questions, user_id=1):
    """
    Inserts a mock test record accessible to `user_id` and returns its mock_test_id.
    """
    mock_test_id = str(uuid.uuid4())
    cursor = conn.cursor()
    try:
        cursor.execute("""
            INSERT INTO mock_tests (mock_test_id, user_id, mock_name, category, subject_id, total_questions)
            VALUES (%s, %s, %s, %s, %s, %s)
        """, (mock_test_id, user_id, mock_name, category, subject_id, total_questions))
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
        bulk_execute_values(
            conn,
            cursor,
            pg_sql="""
                INSERT INTO mock_test_questions (mock_test_id, question_id, sequence)
                VALUES %s
            """,
            mysql_sql="""
                INSERT INTO mock_test_questions (mock_test_id, question_id, sequence)
                VALUES (%s, %s, %s)
            """,
            rows=rows,
        )
    finally:
        cursor.close()


def delete_mock_test(conn, mock_test_id, user_id=None):
    """
    Smart delete:
    - If the mock test has no attempts -> hard delete (remove all linked data).
    - If it has attempts -> soft delete (set is_active = FALSE to preserve history).
    Questions in the `questions` table are always preserved.
    """
    cursor = conn.cursor()
    try:
        if user_id is not None:
            cursor.execute(
                "SELECT 1 FROM mock_tests WHERE mock_test_id = %s AND user_id = %s",
                (mock_test_id, user_id),
            )
            if not cursor.fetchone():
                return None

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
            cursor.execute("""
                DELETE FROM test_questions
                WHERE test_id IN (
                    SELECT test_id FROM tests WHERE mock_test_id = %s
                )
            """, (mock_test_id,))
            cursor.execute(
                "DELETE FROM tests WHERE mock_test_id = %s",
                (mock_test_id,)
            )
            cursor.execute(
                "DELETE FROM mock_tests WHERE mock_test_id = %s",
                (mock_test_id,)
            )

        return attempt_count > 0  # True = soft deleted, False = hard deleted
    finally:
        cursor.close()
