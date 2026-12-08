"""
Read/write path for question_bookmarks.

toggle_bookmark — inserts or deletes a bookmark row and returns the
    new bookmarked state. A single call is idempotent in either direction.

get_bookmarks — returns all bookmark rows for a user, newest first.
    Used on test page load to pre-populate the bookmark button state
    for each question in the current test.
"""


from database.database import is_postgres


def toggle_bookmark(conn, user_id, question_id, test_id=None):
    """
    Atomically toggles the bookmark for (user_id, question_id).

    Strategy:
      - Attempt INSERT. If the row didn't exist -> bookmarked (return True).
      - If duplicate conflict fires -> row existed -> DELETE it (return False).

    Returns True  — question is now bookmarked.
    Returns False — bookmark was removed.
    """

    cursor = conn.cursor()

    try:
        if is_postgres(conn):
            cursor.execute(
                """
                INSERT INTO question_bookmarks (user_id, question_id, test_id)
                VALUES (%s, %s, %s)
                ON CONFLICT (user_id, question_id) DO NOTHING
                """,
                (user_id, question_id, test_id),
            )
        else:
            cursor.execute(
                """
                INSERT INTO question_bookmarks (user_id, question_id, test_id)
                VALUES (%s, %s, %s)
                ON DUPLICATE KEY UPDATE user_id = user_id
                """,
                (user_id, question_id, test_id),
            )

        # rowcount == 1 → new row inserted (bookmarked)
        # rowcount == 0 → duplicate key fired, nothing changed yet
        if cursor.rowcount == 1:
            return True

        # Duplicate existed — remove the bookmark
        cursor.execute(
            """
            DELETE FROM question_bookmarks
            WHERE user_id = %s AND question_id = %s
            """,
            (user_id, question_id),
        )
        return False

    finally:
        cursor.close()


def get_bookmarks(conn, user_id):
    """
    Returns all bookmarks for a user as a list of dicts:
    [{ "question_id": "...", "created_at": <datetime> }, ...]

    Ordered newest-first so the frontend can display a bookmark list
    in chronological order if needed.
    """

    cursor = conn.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT question_id, created_at
            FROM question_bookmarks
            WHERE user_id = %s
            ORDER BY created_at DESC
            """,
            (user_id,),
        )

        return cursor.fetchall()

    finally:
        cursor.close()


def update_bookmark_meta(conn, user_id, question_id, note=None, mastery_status=None):
    """
    Updates personal note and/or mastery_status ('review' | 'mastered') on a bookmark.
    Returns True if a row was updated, False if the bookmark does not exist.
    """
    updates = []
    params = []

    if note is not None:
        updates.append("note = %s")
        params.append(note.strip() or None)
    if mastery_status is not None:
        updates.append("mastery_status = %s")
        params.append(mastery_status)

    if not updates:
        return True

    params.extend([user_id, question_id])
    cursor = conn.cursor()
    try:
        cursor.execute(
            f"""
            UPDATE question_bookmarks
            SET {', '.join(updates)}
            WHERE user_id = %s AND question_id = %s
            """,
            params,
        )
        return cursor.rowcount > 0
    finally:
        cursor.close()


def get_bookmarked_questions(conn, user_id):
    """
    Returns full question details for all of a user's bookmarked questions.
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
                q.source,
                q.asked_in,
                qb.test_id,
                qb.note,
                COALESCE(qb.mastery_status, 'review') AS mastery_status,
                (
                    SELECT ta.attempt_id 
                    FROM test_attempts ta 
                    WHERE ta.test_id = qb.test_id AND ta.user_id = qb.user_id 
                    ORDER BY ta.started_at DESC 
                    LIMIT 1
                ) as latest_attempt_id
            FROM question_bookmarks qb
            JOIN questions q ON q.question_id = qb.question_id
            WHERE qb.user_id = %s
            ORDER BY qb.created_at DESC
            """,
            (user_id,),
        )

        return cursor.fetchall()

    finally:
        cursor.close()


def update_bookmark_meta(conn, user_id, question_id, note=None, mastery_status=None):
    """
    Updates personal note and/or mastery_status ('review' | 'mastered') on a bookmark.
    Returns True if a row was updated, False if the bookmark does not exist.
    """
    updates = []
    params = []

    if note is not None:
        updates.append("note = %s")
        params.append(note.strip() or None)
    if mastery_status is not None:
        updates.append("mastery_status = %s")
        params.append(mastery_status)

    if not updates:
        return True

    params.extend([user_id, question_id])
    cursor = conn.cursor()
    try:
        cursor.execute(
            f"""
            UPDATE question_bookmarks
            SET {', '.join(updates)}
            WHERE user_id = %s AND question_id = %s
            """,
            params,
        )
        return cursor.rowcount > 0
    finally:
        cursor.close()

