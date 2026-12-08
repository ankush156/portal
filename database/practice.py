import uuid
from database.database import is_postgres

def create_practice_session(
    conn,
    user_id,
    subject_id=None,
    sub_subject_id=None,
    topic_id=None,
    sub_topic_id=None,
):
    session_id = str(uuid.uuid4())
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            INSERT INTO practice_sessions 
            (session_id, user_id, subject_id, sub_subject_id, topic_id, sub_topic_id)
            VALUES (%s, %s, %s, %s, %s, %s)
            """,
            (session_id, user_id, subject_id, sub_subject_id, topic_id, sub_topic_id)
        )
        return session_id
    finally:
        cursor.close()

def get_more_practice_questions(conn, session_id, limit=25, user_id=1):
    """
    Fetches random questions matching the session's hierarchy that 
    have NOT been added to this session yet.
    """
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            "SELECT user_id, subject_id, sub_subject_id, topic_id, sub_topic_id FROM practice_sessions WHERE session_id = %s AND user_id = %s",
            (session_id, user_id)
        )
        session = cursor.fetchone()
        if not session:
            return []

        filter_column = None
        filter_value = None
        for col in ["sub_topic_id", "topic_id", "sub_subject_id", "subject_id"]:
            if session[col] is not None:
                filter_column = col
                filter_value = session[col]
                break

        if filter_column is None:
            from fastapi import HTTPException
            raise HTTPException(status_code=400, detail="Practice session has no hierarchy filters — cannot fetch questions.")

        rand_fn = "RANDOM()" if is_postgres(conn) else "RAND()"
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
                q.user_added_explanation,
                q.user_added_explanation_updated_at,
                q.user_given_rating_updated_at,
                q.source,
                q.asked_in,
                (rq.report_id IS NOT NULL) AS is_reported
            FROM questions q
            LEFT JOIN reported_questions rq ON q.question_id = rq.question_id AND rq.user_id = %s AND rq.status = 'pending'
            WHERE q.{filter_column} = %s
            AND q.is_active = TRUE
            AND q.question_id NOT IN (
                SELECT question_id FROM practice_session_questions WHERE session_id = %s
            )
            ORDER BY {rand_fn}
            LIMIT %s
        """
        cursor.execute(query, (user_id, filter_value, session_id, limit))
        questions = cursor.fetchall()

        if questions:
            # Add them to the session
            insert_q = """
                INSERT INTO practice_session_questions (session_id, question_id)
                VALUES (%s, %s)
            """
            cursor.executemany(insert_q, [(session_id, q["question_id"]) for q in questions])

        return questions
    finally:
        cursor.close()

def save_practice_answers(conn, session_id, answers):
    cursor = conn.cursor()
    try:
        if is_postgres(conn):
            query = """
                INSERT INTO practice_answers
                (session_id, question_id, selected_answer, is_correct, time_spent_seconds)
                VALUES (%s, %s, %s, %s, %s)
                ON CONFLICT (session_id, question_id) DO UPDATE SET
                selected_answer = EXCLUDED.selected_answer,
                is_correct = EXCLUDED.is_correct,
                time_spent_seconds = EXCLUDED.time_spent_seconds
            """
        else:
            query = """
                INSERT INTO practice_answers 
                (session_id, question_id, selected_answer, is_correct, time_spent_seconds)
                VALUES (%s, %s, %s, %s, %s)
                ON DUPLICATE KEY UPDATE 
                selected_answer = VALUES(selected_answer),
                is_correct = VALUES(is_correct),
                time_spent_seconds = VALUES(time_spent_seconds)
            """
        cursor.executemany(
            query,
            [
                (
                    session_id,
                    a.question_id,
                    a.selected_answer,
                    a.is_correct,
                    a.time_spent_seconds,
                )
                for a in answers
            ]
        )
        
        cursor.execute("UPDATE practice_sessions SET ended_at = CURRENT_TIMESTAMP WHERE session_id = %s", (session_id,))
    finally:
        cursor.close()

def get_practice_sessions_history(conn, user_id):
    """
    Returns a list of past practice sessions for the user.
    """
    cursor = conn.cursor(dictionary=True)
    try:
        query = """
            SELECT 
                ps.session_id,
                ps.started_at,
                ps.ended_at,
                s.name AS subject_name,
                COUNT(psq.question_id) AS total_questions,
                SUM(CASE WHEN pa.is_correct IS TRUE  THEN 1 ELSE 0 END) AS correct_count,
                SUM(CASE WHEN pa.is_correct IS FALSE THEN 1 ELSE 0 END) AS incorrect_count,
                SUM(pa.time_spent_seconds) AS total_time_seconds
            FROM practice_sessions ps
            LEFT JOIN subjects s ON ps.subject_id = s.subject_id
            LEFT JOIN practice_session_questions psq ON ps.session_id = psq.session_id
            LEFT JOIN practice_answers pa ON ps.session_id = pa.session_id AND psq.question_id = pa.question_id
            WHERE ps.user_id = %s AND ps.ended_at IS NOT NULL
            GROUP BY ps.session_id, ps.started_at, ps.ended_at, s.name
            ORDER BY ps.started_at DESC
        """
        cursor.execute(query, (user_id,))
        return cursor.fetchall()
    finally:
        cursor.close()

def get_practice_session_details(conn, session_id, user_id=1):
    """
    Returns the questions and user answers for a completed practice session.
    Returns None if the session_id doesn't exist (so the route can raise 404).
    Returns [] if the session exists but has no questions yet.
    """
    cursor = conn.cursor(dictionary=True)
    try:
        # Check session existence and ownership
        cursor.execute(
            "SELECT 1 FROM practice_sessions WHERE session_id = %s AND user_id = %s",
            (session_id, user_id)
        )
        if cursor.fetchone() is None:
            return None

        query = """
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
                pa.selected_answer,
                pa.is_correct,
                pa.time_spent_seconds,
                q.is_active,
                (rq.report_id IS NOT NULL) AS is_reported
            FROM practice_session_questions psq
            JOIN questions q ON psq.question_id = q.question_id
            LEFT JOIN practice_answers pa ON psq.session_id = pa.session_id AND q.question_id = pa.question_id
            LEFT JOIN reported_questions rq ON q.question_id = rq.question_id AND rq.user_id = %s AND rq.status = 'pending'
            WHERE psq.session_id = %s
            ORDER BY psq.added_at ASC
        """
        cursor.execute(query, (user_id, session_id))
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
        return questions
    finally:
        cursor.close()


def create_practice_session_with_questions(conn, user_id, subject_id, question_ids):
    """
    Creates a practice session pre-loaded with a specific ordered list of question_ids.
    Used by the Hand Pick feature so the user can practice their curated custom test.
    The caller is responsible for shuffling question_ids before calling this.
    """
    session_id = str(uuid.uuid4())
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            INSERT INTO practice_sessions
            (session_id, user_id, subject_id)
            VALUES (%s, %s, %s)
            """,
            (session_id, user_id, subject_id)
        )

        if question_ids:
            cursor.executemany(
                """
                INSERT INTO practice_session_questions (session_id, question_id)
                VALUES (%s, %s)
                """,
                [(session_id, qid) for qid in question_ids]
            )

        return session_id
    finally:
        cursor.close()
