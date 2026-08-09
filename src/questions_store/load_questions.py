import json
import os
import sys


# ============================================================
# PROJECT ROOT
# ============================================================

PROJECT_ROOT = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "..")
)

sys.path.append(PROJECT_ROOT)


# ============================================================
# IMPORT DATABASE FUNCTIONS
# ============================================================

from database.database import get_db_connection

from database.models import (
    get_or_create_subject,
    get_or_create_sub_subject,
    get_or_create_topic,
    get_or_create_sub_topic,
    question_exists,
    insert_question,
)


# ============================================================
# PATHS / CONSTANTS
# ============================================================

JSON_PATH = os.path.join(os.path.dirname(__file__), "questions.json")
SKIP_PATH = os.path.join(os.path.dirname(__file__), "skip.json")

REQUIRED_FIELDS = [
    "subject", "sub_subject", "topic", "sub_topic",
    "question",
    "option_a", "option_b", "option_c", "option_d",
    "correct_answer",
]

VALID_ANSWERS = {"a", "b", "c", "d"}


# ============================================================
# LOAD QUESTIONS
# ============================================================

def load_questions():

    print("Loading questions.json...")

    with open(JSON_PATH, "r", encoding="utf-8") as f:
        questions = json.load(f)

    print(f"Found {len(questions)} questions.")

    hierarchy_cache = {}
    inserted = 0

    # Every skip (missing field, invalid answer, duplicate,
    # error) is recorded here as {reason, details, entry}.
    # This is the single source of truth for both the summary
    # printout and skip.json.
    skipped = []

    with get_db_connection() as conn:

        for index, entry in enumerate(questions, start=1):

            print(f"\nProcessing question {index}/{len(questions)}...")

            # ------------------------------------------------
            # Validate required fields
            # ------------------------------------------------

            missing = [
                field for field in REQUIRED_FIELDS
                if not entry.get(field)
            ]

            if missing:
                skipped.append({
                    "reason": "missing_field",
                    "details": f"Missing fields: {missing}",
                    "entry": entry
                })
                print(f"  SKIPPED - Missing fields: {missing}")
                continue

            # ------------------------------------------------
            # Validate + normalize correct_answer
            # ------------------------------------------------

            answer = str(entry["correct_answer"]).strip().lower()

            if answer not in VALID_ANSWERS:
                skipped.append({
                    "reason": "invalid_correct_answer",
                    "details": (
                        f"Got {entry['correct_answer']!r}, "
                        f"expected a/b/c/d"
                    ),
                    "entry": entry
                })
                print(f"  SKIPPED - Invalid correct_answer: {entry['correct_answer']!r}")
                continue

            entry["correct_answer"] = answer

            try:

                # ------------------------------------------------
                # Resolve hierarchy (subject -> sub_subject ->
                # topic -> sub_topic), caching each lookup so
                # repeated names don't hit the DB again.
                # ------------------------------------------------

                subject_id = hierarchy_cache.get(entry["subject"])
                if subject_id is None:
                    subject_id = get_or_create_subject(conn, entry["subject"])
                    hierarchy_cache[entry["subject"]] = subject_id

                sub_subject_key = (subject_id, entry["sub_subject"])
                sub_subject_id = hierarchy_cache.get(sub_subject_key)
                if sub_subject_id is None:
                    sub_subject_id = get_or_create_sub_subject(
                        conn, subject_id, entry["sub_subject"]
                    )
                    hierarchy_cache[sub_subject_key] = sub_subject_id

                topic_key = (sub_subject_id, entry["topic"])
                topic_id = hierarchy_cache.get(topic_key)
                if topic_id is None:
                    topic_id = get_or_create_topic(
                        conn, sub_subject_id, entry["topic"]
                    )
                    hierarchy_cache[topic_key] = topic_id

                sub_topic_key = (topic_id, entry["sub_topic"])
                sub_topic_id = hierarchy_cache.get(sub_topic_key)
                if sub_topic_id is None:
                    sub_topic_id = get_or_create_sub_topic(
                        conn, topic_id, entry["sub_topic"]
                    )
                    hierarchy_cache[sub_topic_key] = sub_topic_id

                print(
                    f"  Subject ID: {subject_id} | "
                    f"Sub-subject ID: {sub_subject_id} | "
                    f"Topic ID: {topic_id} | "
                    f"Sub-topic ID: {sub_topic_id}"
                )

                # ------------------------------------------------
                # Check duplicate
                # ------------------------------------------------

                if question_exists(conn, sub_topic_id, entry["question"]):
                    skipped.append({
                        "reason": "duplicate",
                        "details": "Question already exists under this sub-topic",
                        "entry": entry
                    })
                    print("  SKIPPED - Duplicate question")
                    continue

                # ------------------------------------------------
                # Insert
                # ------------------------------------------------

                insert_question(conn, {
                    "subject_id": subject_id,
                    "sub_subject_id": sub_subject_id,
                    "topic_id": topic_id,
                    "sub_topic_id": sub_topic_id,

                    "question": entry["question"],
                    "option_a": entry["option_a"],
                    "option_b": entry["option_b"],
                    "option_c": entry["option_c"],
                    "option_d": entry["option_d"],
                    "correct_answer": entry["correct_answer"],

                    "explanation": entry.get("explanation"),
                    "user_added_explanation": entry.get("user_added_explanation"),

                    # `or 60` (not `.get(key, 60)`) is intentional:
                    # entries commonly set these to 0 to mean
                    # "not yet rated", so any falsy value is
                    # treated the same as a missing key.
                    "user_given_rating": entry.get("user_given_rating") or 60,
                    "score": entry.get("score") or 60.00,

                    "source": entry.get("source"),
                    "asked_in": entry.get("asked_in"),
                })

                inserted += 1
                print("  INSERTED successfully")

            except Exception as e:
                skipped.append({
                    "reason": "error",
                    "details": str(e),
                    "entry": entry
                })
                print(f"  SKIPPED - Error: {e}")
                continue

    # ========================================================
    # SUMMARY
    # ========================================================

    reasons = ["missing_field", "invalid_correct_answer", "duplicate", "error"]
    labels = {
        "missing_field": "Missing field",
        "invalid_correct_answer": "Invalid answer",
        "duplicate": "Duplicate",
        "error": "Error",
    }

    print()
    print("=" * 60)
    print("QUESTION IMPORT SUMMARY")
    print("=" * 60)
    print(f"Total questions in file : {len(questions)}")
    print(f"Inserted                : {inserted}")

    for reason in reasons:
        count = sum(1 for item in skipped if item["reason"] == reason)
        print(f"Skipped ({labels[reason]:<15}): {count}")

    for reason in reasons:
        items = [item for item in skipped if item["reason"] == reason]
        if not items:
            continue

        print()
        print(f"{labels[reason]} - skipped questions:")
        for item in items:
            question_text = item["entry"].get("question", "<no question text>")
            print(f"  - {item['details']}: {question_text[:60]}")

    # --------------------------------------------------------
    # Write skip.json
    # --------------------------------------------------------

    if skipped:
        with open(SKIP_PATH, "w", encoding="utf-8") as f:
            json.dump(skipped, f, indent=4, ensure_ascii=False)

        print()
        print(f"Wrote {len(skipped)} skipped question(s) to: {SKIP_PATH}")

    elif os.path.exists(SKIP_PATH):
        # No skips this run - remove a stale skip.json from a
        # previous run so it doesn't look like these are current.
        os.remove(SKIP_PATH)

    print("=" * 60)
    print("Import complete.")


# ============================================================
# RUN
# ============================================================

if __name__ == "__main__":
    load_questions()