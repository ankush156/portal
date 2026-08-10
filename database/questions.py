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
