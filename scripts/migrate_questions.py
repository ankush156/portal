"""
One-time migration script: populate JSON columns from flat columns.

Run this ONCE against your existing database after deploying the updated
models.py (which adds the new JSON columns via ALTER TABLE).

It is idempotent: rows that already have content_json populated are
skipped so you can safely re-run it if it's interrupted.

Usage:
    py scripts/migrate_questions.py
"""

import json
import sys
import os

# Allow running directly from the project root
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from database.database import get_db_connection
from database.models import create_tables


def migrate():
    print("Ensuring new columns exist (running create_tables)...")
    create_tables()
    print("")
    print("Starting question JSON column migration...")

    with get_db_connection() as conn:
        # --- Fetch all questions that haven't been migrated yet ---
        read_cursor = conn.cursor(dictionary=True)
        read_cursor.execute("""
            SELECT
                question_id,
                question,
                option_a,
                option_b,
                option_c,
                option_d,
                explanation
            FROM questions
            WHERE content_json IS NULL
        """)
        rows = read_cursor.fetchall()
        read_cursor.close()

        total = len(rows)
        print(f"Found {total} question(s) to migrate.")

        if total == 0:
            print("Nothing to do. All questions already have content_json populated.")
            return

        # --- Build update payloads ---
        write_cursor = conn.cursor()
        migrated = 0
        skipped = 0

        for row in rows:
            try:
                # content_json: wrap the plain question text
                content_json = json.dumps(
                    {"text": row["question"]},
                    ensure_ascii=False,
                )

                # options_json: array of {id, text} objects
                options_json = json.dumps([
                    {"id": "a", "text": row["option_a"]},
                    {"id": "b", "text": row["option_b"]},
                    {"id": "c", "text": row["option_c"]},
                    {"id": "d", "text": row["option_d"]},
                ], ensure_ascii=False)

                # explanation_json: single text block, or NULL
                if row["explanation"]:
                    explanation_json = json.dumps(
                        [{"type": "text", "content": row["explanation"]}],
                        ensure_ascii=False,
                    )
                else:
                    explanation_json = None

                write_cursor.execute("""
                    UPDATE questions
                    SET
                        question_type    = 'standard',
                        content_json     = %s,
                        options_json     = %s,
                        explanation_json = %s
                    WHERE question_id = %s
                """, (content_json, options_json, explanation_json, row["question_id"]))

                migrated += 1

            except Exception as e:
                print(f"  [SKIP] question_id={row['question_id']} — error: {e}")
                skipped += 1

        conn.commit()
        write_cursor.close()

    print(f"\nMigration complete.")
    print(f"  Migrated : {migrated}")
    print(f"  Skipped  : {skipped}")
    print(f"  Total    : {total}")


if __name__ == "__main__":
    migrate()
