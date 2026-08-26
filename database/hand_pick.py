"""
Database functions for the Hand Pick (custom mock tests) feature.
"""
import uuid
import random


def create_custom_mock_test(conn, user_id, name, category, subject_id):
    """
    Creates a new custom mock test and returns its ID.
    """
    custom_mock_test_id = str(uuid.uuid4())
    cursor = conn.cursor()
    try:
        cursor.execute("""
            INSERT INTO custom_mock_tests
                (custom_mock_test_id, user_id, name, category, subject_id, total_questions)
            VALUES (%s, %s, %s, %s, %s, 0)
        """, (custom_mock_test_id, user_id, name, category, subject_id))
        return custom_mock_test_id
    finally:
        cursor.close()


def get_all_custom_mock_tests(conn, user_id):
    """
    Returns all custom mock tests for a user, including subject name.
    """
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute("""
            SELECT
                cmt.custom_mock_test_id,
                cmt.name,
                cmt.category,
                cmt.total_questions,
                cmt.created_at,
                s.name AS subject_name,
                s.subject_id
            FROM custom_mock_tests cmt
            JOIN subjects s ON cmt.subject_id = s.subject_id
            WHERE cmt.user_id = %s
            ORDER BY cmt.created_at DESC
        """, (user_id,))
        return cursor.fetchall()
    finally:
        cursor.close()


def get_custom_mock_test_by_id(conn, custom_mock_test_id, user_id):
    """
    Returns metadata for a single custom mock test.
    Returns None if not found or not owned by user.
    """
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute("""
            SELECT
                cmt.custom_mock_test_id,
                cmt.name,
                cmt.category,
                cmt.total_questions,
                cmt.created_at,
                s.name AS subject_name,
                s.subject_id
            FROM custom_mock_tests cmt
            JOIN subjects s ON cmt.subject_id = s.subject_id
            WHERE cmt.custom_mock_test_id = %s AND cmt.user_id = %s
        """, (custom_mock_test_id, user_id))
        return cursor.fetchone()
    finally:
        cursor.close()


def get_custom_mock_test_questions(conn, custom_mock_test_id):
    """
    Returns all questions for a custom mock test, ordered by added_at.
    """
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute("""
            SELECT
                q.question_id,
                q.question,
                q.option_a, q.option_b, q.option_c, q.option_d,
                q.correct_answer,
                q.explanation,
                q.question_type,
                q.content_json,
                q.options_json,
                q.explanation_json,
                q.user_added_explanation,
                q.user_given_rating,
                q.source,
                q.asked_in,
                q.is_active,
                ss.name AS sub_subject_name,
                t.name  AS topic_name,
                st.name AS sub_topic_name,
                cmtq.added_at
            FROM custom_mock_test_questions cmtq
            JOIN questions q  ON cmtq.question_id = q.question_id
            JOIN sub_subjects ss ON q.sub_subject_id = ss.sub_subject_id
            JOIN topics t       ON q.topic_id = t.topic_id
            JOIN sub_topics st  ON q.sub_topic_id = st.sub_topic_id
            WHERE cmtq.custom_mock_test_id = %s
            ORDER BY cmtq.added_at ASC
        """, (custom_mock_test_id,))
        return cursor.fetchall()
    finally:
        cursor.close()


def add_question_to_custom_test(conn, custom_mock_test_id, question_id):
    """
    Adds a question to a custom mock test.
    Returns True if added, False if it was already present (duplicate).
    Also increments total_questions on the parent record.
    """
    cursor = conn.cursor()
    try:
        # Check if already present
        cursor.execute("""
            SELECT COUNT(*) FROM custom_mock_test_questions
            WHERE custom_mock_test_id = %s AND question_id = %s
        """, (custom_mock_test_id, question_id))
        if cursor.fetchone()[0] > 0:
            return False  # already in test

        cursor.execute("""
            INSERT INTO custom_mock_test_questions (custom_mock_test_id, question_id)
            VALUES (%s, %s)
        """, (custom_mock_test_id, question_id))

        cursor.execute("""
            UPDATE custom_mock_tests
            SET total_questions = total_questions + 1
            WHERE custom_mock_test_id = %s
        """, (custom_mock_test_id,))
        return True
    finally:
        cursor.close()


def remove_question_from_custom_test(conn, custom_mock_test_id, question_id):
    """
    Removes a question from a custom mock test and decrements total_questions.
    Returns True if removed, False if not found.
    """
    cursor = conn.cursor()
    try:
        cursor.execute("""
            DELETE FROM custom_mock_test_questions
            WHERE custom_mock_test_id = %s AND question_id = %s
        """, (custom_mock_test_id, question_id))
        rows_deleted = cursor.rowcount

        if rows_deleted > 0:
            cursor.execute("""
                UPDATE custom_mock_tests
                SET total_questions = GREATEST(total_questions - 1, 0)
                WHERE custom_mock_test_id = %s
            """, (custom_mock_test_id,))

        return rows_deleted > 0
    finally:
        cursor.close()


def move_question_between_custom_tests(conn, from_test_id, to_test_id, question_id):
    """
    Moves a question from one custom test to another.
    Returns True if the move succeeded.
    """
    removed = remove_question_from_custom_test(conn, from_test_id, question_id)
    if not removed:
        return False
    add_question_to_custom_test(conn, to_test_id, question_id)
    return True


def get_random_question_ids_from_custom_test(conn, custom_mock_test_id):
    """
    Returns all question_ids for a custom test in a random order.
    Used when starting a test or practice session.
    """
    cursor = conn.cursor()
    try:
        cursor.execute("""
            SELECT question_id
            FROM custom_mock_test_questions
            WHERE custom_mock_test_id = %s
        """, (custom_mock_test_id,))
        ids = [row[0] for row in cursor.fetchall()]
        random.shuffle(ids)
        return ids
    finally:
        cursor.close()


def delete_custom_mock_test(conn, custom_mock_test_id, user_id):
    """
    Hard deletes a custom mock test and all its question links.
    Also nullifies custom_mock_test_id on any graded test sessions that
    referenced this custom test, so they are unlinked but preserved.
    Returns True if deleted, False if not found or not owned by user.
    """
    cursor = conn.cursor()
    try:
        # Verify ownership first
        cursor.execute("""
            SELECT COUNT(*) FROM custom_mock_tests
            WHERE custom_mock_test_id = %s AND user_id = %s
        """, (custom_mock_test_id, user_id))
        if cursor.fetchone()[0] == 0:
            return False

        # Unlink any graded test sessions that referenced this custom test
        cursor.execute("""
            UPDATE tests
            SET custom_mock_test_id = NULL
            WHERE custom_mock_test_id = %s
        """, (custom_mock_test_id,))

        # Remove question links first (FK constraint)
        cursor.execute("""
            DELETE FROM custom_mock_test_questions
            WHERE custom_mock_test_id = %s
        """, (custom_mock_test_id,))

        # Remove the test itself
        cursor.execute("""
            DELETE FROM custom_mock_tests
            WHERE custom_mock_test_id = %s
        """, (custom_mock_test_id,))
        return True
    finally:
        cursor.close()
