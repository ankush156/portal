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
    finally:
        cursor.close()

def edit_question(
    conn, 
    question_id: str, 
    question: str | None, 
    option_a: str | None, 
    option_b: str | None, 
    option_c: str | None, 
    option_d: str | None, 
    correct_answer: str, 
    explanation: str | None,
    question_type: str = "standard",
    content_json: dict | list | None = None,
    options_json: list | None = None,
    explanation_json: list | None = None
):
    """
    Edits a question. Safely syncs flat fields and JSON fields depending on what was provided.
    """
    import json as _json

    # If the user edited via advanced JSON mode, we use the JSON fields
    # and derive the flat fields for fallback sync.
    if content_json or options_json:
        # Derive flat question
        if question_type == "standard" and content_json and isinstance(content_json, dict):
            question = content_json.get("text", "")
        else:
            # Fallback for complex types
            if content_json and isinstance(content_json, dict):
                question = content_json.get("text") or content_json.get("preamble") or content_json.get("passage") or "Structured Question"
            else:
                question = "Structured Question"
                
        # Derive flat options
        option_a = option_b = option_c = option_d = ""
        if options_json and isinstance(options_json, list):
            for opt in options_json:
                if not isinstance(opt, dict): continue
                oid = str(opt.get("id", "")).lower()
                text = str(opt.get("text", ""))
                if oid == "a": option_a = text
                elif oid == "b": option_b = text
                elif oid == "c": option_c = text
                elif oid == "d": option_d = text
                
        # Derive flat explanation
        explanation = ""
        if explanation_json and isinstance(explanation_json, list):
            text_blocks = [b.get("content", "") for b in explanation_json if isinstance(b, dict) and b.get("type") == "text"]
            explanation = "\n\n".join(text_blocks)
            
        content_json_str = _json.dumps(content_json, ensure_ascii=False) if content_json else None
        options_json_str = _json.dumps(options_json, ensure_ascii=False) if options_json else None
        explanation_json_str = _json.dumps(explanation_json, ensure_ascii=False) if explanation_json else None

    else:
        # If they edited via the simple UI (no JSON provided),
        # we synthesize the JSON from the flat fields.
        content_json_str = _json.dumps({"text": question or ""}, ensure_ascii=False)
        options_json_str = _json.dumps([
            {"id": "a", "text": option_a or ""},
            {"id": "b", "text": option_b or ""},
            {"id": "c", "text": option_c or ""},
            {"id": "d", "text": option_d or ""},
        ], ensure_ascii=False)
        explanation_json_str = (
            _json.dumps([{"type": "text", "content": explanation}], ensure_ascii=False)
            if explanation else None
        )
        question_type = "standard"

    cursor = conn.cursor()
    try:
        query = """
            UPDATE questions
            SET question = %s, option_a = %s, option_b = %s, option_c = %s, option_d = %s,
                correct_answer = %s, explanation = %s,
                question_type = %s, content_json = %s, options_json = %s, explanation_json = %s
            WHERE question_id = %s
        """
        cursor.execute(query, (
            question, option_a, option_b, option_c, option_d,
            correct_answer, explanation,
            question_type, content_json_str, options_json_str, explanation_json_str,
            question_id,
        ))
    finally:
        cursor.close()
