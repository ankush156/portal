"""
Read-only access to the question hierarchy tables:
subjects -> sub_subjects -> topics -> sub_topics

This module is intentionally separate from models.py:
models.py owns the write path used by the import pipeline
(get_or_create_*, insert_question, hashing/dedup), while this
file owns the read path used to serve the hierarchy to the
frontend. No writes, no side effects, no business logic here -
just SELECTs.

Each function takes an already-open `conn` (opened by the
caller via get_db_connection()) and returns a list of plain
dicts with raw DB column names. Renaming to camelCase for the
API response is handled in schemas.py, not here - this file
should stay a 1:1 mirror of the tables.
"""


def get_all_subjects(conn):
    """
    Returns question-bank subjects, excluding labels used only by mock collections:
    [{ "subject_id": 1, "name": "Indian polity" }, ...]
    """

    cursor = conn.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT s.subject_id, s.name FROM subjects s
            WHERE EXISTS (SELECT 1 FROM questions q WHERE q.subject_id = s.subject_id)
            ORDER BY s.name
            """
        )
        return cursor.fetchall()

    finally:
        cursor.close()


def get_all_sub_subjects(conn):
    """
    Returns every sub-subject as a list of dicts:
    [{ "sub_subject_id": 5, "subject_id": 1, "name": "Union judiciary" }, ...]
    """

    cursor = conn.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT sub_subject_id, subject_id, name
            FROM sub_subjects
            ORDER BY name
            """
        )
        return cursor.fetchall()

    finally:
        cursor.close()


def get_all_topics(conn):
    """
    Returns every topic as a list of dicts:
    [{ "topic_id": 12, "sub_subject_id": 5, "name": "Structure of judiciary" }, ...]
    """

    cursor = conn.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT topic_id, sub_subject_id, name
            FROM topics
            ORDER BY name
            """
        )
        return cursor.fetchall()

    finally:
        cursor.close()


def get_all_sub_topics(conn):
    """
    Returns every sub-topic as a list of dicts:
    [{ "sub_topic_id": 30, "topic_id": 12, "name": "Basics" }, ...]
    """

    cursor = conn.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT sub_topic_id, topic_id, name
            FROM sub_topics
            ORDER BY name
            """
        )
        return cursor.fetchall()

    finally:
        cursor.close()