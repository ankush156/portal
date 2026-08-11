import uuid

def insert_report(conn, question_id: str, user_id: int, reason: str, comments: str):
    """
    Inserts a new reported question.
    """
    report_id = str(uuid.uuid4())
    cursor = conn.cursor()
    try:
        query = """
            INSERT INTO reported_questions (report_id, question_id, user_id, reason, comments)
            VALUES (%s, %s, %s, %s, %s)
        """
        cursor.execute(query, (report_id, question_id, user_id, reason, comments))
        return report_id
    finally:
        cursor.close()

def get_all_reports(conn, status=None):
    """
    Fetches reports, optionally filtered by status.
    Joins with questions table to get question details.
    """
    cursor = conn.cursor(dictionary=True)
    try:
        where_clause = ""
        params = []
        if status:
            where_clause = "WHERE r.status = %s"
            params.append(status)
            
        query = f"""
            SELECT 
                r.report_id, r.reason, r.comments, r.status, r.created_at, r.solved_at,
                q.question_id, q.question, q.option_a, q.option_b, q.option_c, q.option_d, q.correct_answer, q.explanation,
                q.question_type, q.content_json, q.options_json, q.explanation_json
            FROM reported_questions r
            JOIN questions q ON r.question_id = q.question_id
            {where_clause}
            ORDER BY r.created_at DESC
        """
        cursor.execute(query, tuple(params))
        return cursor.fetchall()
    finally:
        cursor.close()

def mark_report_solved(conn, report_id: str):
    """
    Marks a report as solved.
    """
    cursor = conn.cursor()
    try:
        query = """
            UPDATE reported_questions
            SET status = 'solved', solved_at = NOW()
            WHERE report_id = %s
        """
        cursor.execute(query, (report_id,))
    finally:
        cursor.close()
