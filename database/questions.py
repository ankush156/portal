def update_user_explanation(conn, question_id: str, explanation: str | None):
    """
    Updates the user_added_explanation and its updated_at timestamp.
    """
    cursor = conn.cursor()
    try:
        query = """
            UPDATE questions
            SET user_added_explanation = %s,
                user_added_explanation_updated_at = NOW()
            WHERE question_id = %s
        """
        cursor.execute(query, (explanation, question_id))
        conn.commit()
    finally:
        cursor.close()

def update_user_rating(conn, question_id: str, rating: int):
    """
    Updates the user_given_rating and its updated_at timestamp.
    """
    cursor = conn.cursor()
    try:
        query = """
            UPDATE questions
            SET user_given_rating = %s,
                user_given_rating_updated_at = NOW()
            WHERE question_id = %s
        """
        cursor.execute(query, (rating, question_id))
        conn.commit()
    finally:
        cursor.close()

def soft_delete_question(conn, question_id: str):
    """
    Sets is_active to FALSE for a question.
    """
    cursor = conn.cursor()
    try:
        query = "UPDATE questions SET is_active = FALSE WHERE question_id = %s"
        cursor.execute(query, (question_id,))
        conn.commit()
    finally:
        cursor.close()

def edit_question(conn, question_id: str, question: str, option_a: str, option_b: str, option_c: str, option_d: str, correct_answer: str, explanation: str):
    """
    Edits a question's core fields.
    """
    cursor = conn.cursor()
    try:
        query = """
            UPDATE questions
            SET question = %s, option_a = %s, option_b = %s, option_c = %s, option_d = %s,
                correct_answer = %s, explanation = %s
            WHERE question_id = %s
        """
        cursor.execute(query, (question, option_a, option_b, option_c, option_d, correct_answer, explanation, question_id))
        conn.commit()
    finally:
        cursor.close()
