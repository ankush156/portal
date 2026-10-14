"""
delete_questions.py
-------------------
Deletes all questions (and their dependent rows) under a given hierarchy path:
    Subject -> Sub-subject -> Topic  (including ALL sub-topics under that topic)

Deletion order respects FK constraints:
    1. test_attempt_answers
    2. practice_answers
    3. question_bookmarks
    4. reported_questions
    5. test_questions
    6. mock_test_questions
    7. custom_mock_test_questions
    8. practice_session_questions
    9. questions  <- finally

Usage:
    py scripts/delete_questions.py
    py scripts/delete_questions.py --confirm    <- actually deletes
"""

import sys
import os

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from database.database import get_db_connection

# -------------------------------------------------
# CONFIGURE WHAT TO DELETE
# -------------------------------------------------
TARGET_SUBJECT     = "English"
TARGET_SUB_SUBJECT = "Vocabulary"
TARGET_TOPIC       = "one word substitution"   # case-insensitive match
# -------------------------------------------------

DRY_RUN = "--confirm" not in sys.argv


def resolve_hierarchy(conn):
    cursor = conn.cursor(dictionary=True)
    try:
        cursor.execute(
            "SELECT subject_id FROM subjects WHERE LOWER(name) = LOWER(%s)",
            (TARGET_SUBJECT,)
        )
        row = cursor.fetchone()
        if not row:
            print(f"[ERROR] Subject '{TARGET_SUBJECT}' not found.")
            return None, None, None
        subject_id = row["subject_id"]

        cursor.execute(
            """
            SELECT sub_subject_id FROM sub_subjects
            WHERE subject_id = %s AND LOWER(name) = LOWER(%s)
            """,
            (subject_id, TARGET_SUB_SUBJECT)
        )
        row = cursor.fetchone()
        if not row:
            print(f"[ERROR] Sub-subject '{TARGET_SUB_SUBJECT}' not found under '{TARGET_SUBJECT}'.")
            return None, None, None
        sub_subject_id = row["sub_subject_id"]

        cursor.execute(
            """
            SELECT topic_id FROM topics
            WHERE sub_subject_id = %s AND LOWER(name) = LOWER(%s)
            """,
            (sub_subject_id, TARGET_TOPIC)
        )
        row = cursor.fetchone()
        if not row:
            print(f"[ERROR] Topic '{TARGET_TOPIC}' not found under '{TARGET_SUB_SUBJECT}'.")
            return None, None, None
        topic_id = row["topic_id"]

        return subject_id, sub_subject_id, topic_id

    finally:
        cursor.close()


def get_question_ids(conn, topic_id):
    cursor = conn.cursor()
    try:
        cursor.execute(
            "SELECT question_id FROM questions WHERE topic_id = %s",
            (topic_id,)
        )
        return [row[0] for row in cursor.fetchall()]
    finally:
        cursor.close()


def get_sub_topic_ids(conn, topic_id):
    cursor = conn.cursor()
    try:
        cursor.execute(
            "SELECT sub_topic_id, name FROM sub_topics WHERE topic_id = %s",
            (topic_id,)
        )
        return cursor.fetchall()
    finally:
        cursor.close()


def delete_from(conn, table, column, ids, label):
    if not ids:
        print(f"  {label}: 0 rows")
        return 0

    cursor = conn.cursor()
    placeholders = ",".join(["%s"] * len(ids))
    try:
        cursor.execute(
            f"SELECT COUNT(*) FROM `{table}` WHERE `{column}` IN ({placeholders})",
            ids
        )
        count = cursor.fetchone()[0]

        if not DRY_RUN and count > 0:
            cursor.execute(
                f"DELETE FROM `{table}` WHERE `{column}` IN ({placeholders})",
                ids
            )

        action = "[DRY RUN] Would delete" if DRY_RUN else "Deleted"
        print(f"  {action} {count} row(s) from `{table}`")
        return count
    finally:
        cursor.close()


def run():
    mode = "DRY RUN (preview only)" if DRY_RUN else "LIVE DELETE"
    print(f"\n{'='*55}")
    print(f"  delete_questions.py  --  {mode}")
    print(f"{'='*55}")
    print(f"  Target : {TARGET_SUBJECT} -> {TARGET_SUB_SUBJECT} -> {TARGET_TOPIC}")
    print(f"  Scope  : topic_id + all sub-topics under it")
    print(f"{'='*55}\n")

    if DRY_RUN:
        print("  (Run with --confirm to actually delete)\n")

    with get_db_connection() as conn:
        subject_id, sub_subject_id, topic_id = resolve_hierarchy(conn)
        if topic_id is None:
            return

        print(f"  Resolved -> subject_id={subject_id}, sub_subject_id={sub_subject_id}, topic_id={topic_id}")

        sub_topics = get_sub_topic_ids(conn, topic_id)
        print(f"\n  Sub-topics under '{TARGET_TOPIC}' ({len(sub_topics)}):")
        for st_id, st_name in sub_topics:
            print(f"    sub_topic_id={st_id}  name='{st_name}'")

        question_ids = get_question_ids(conn, topic_id)
        print(f"\n  Questions found: {len(question_ids)}")

        if not question_ids:
            print("\n  Nothing to delete. Exiting.")
            return

        print(f"\n  Deleting dependent rows first...\n")

        delete_from(conn, "test_attempt_answers",       "question_id", question_ids, "test_attempt_answers")
        delete_from(conn, "practice_answers",            "question_id", question_ids, "practice_answers")
        delete_from(conn, "question_bookmarks",          "question_id", question_ids, "question_bookmarks")
        delete_from(conn, "reported_questions",          "question_id", question_ids, "reported_questions")
        delete_from(conn, "test_questions",              "question_id", question_ids, "test_questions")
        delete_from(conn, "mock_test_questions",         "question_id", question_ids, "mock_test_questions")
        delete_from(conn, "custom_mock_test_questions",  "question_id", question_ids, "custom_mock_test_questions")
        delete_from(conn, "practice_session_questions",  "question_id", question_ids, "practice_session_questions")

        print()
        delete_from(conn, "questions", "question_id", question_ids, "questions (main)")

        if not DRY_RUN:
            conn.commit()
            print(f"\n  Done. {len(question_ids)} question(s) permanently deleted.")
        else:
            print(f"\n  Dry run complete. No changes made.")
            print(f"  Run with --confirm to permanently delete {len(question_ids)} question(s).")

    print()


if __name__ == "__main__":
    run()
