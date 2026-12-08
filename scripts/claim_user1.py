"""
Maps user_id = 1 (all historical personal data) to a specific user's email.

If the user already logged in once and got a new user_id (e.g. user_id = 2),
this script transfers any attempts/bookmarks/practice/mock_tests/hand_pick rows
from that temporary user_id to user_id = 1, updates user_id = 1 with their
email/name/supabase_uid/avatar_url, and removes the temporary user row.

Usage:
    python scripts/claim_user1.py --email you@example.com
"""

import argparse
import os
import sys

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from database.database import get_db_connection


def claim_user1(email: str):
    email = email.strip().lower()
    with get_db_connection() as conn:
        cur = conn.cursor(dictionary=True)

        cur.execute("SELECT * FROM users WHERE LOWER(email) = %s", (email,))
        target = cur.fetchone()

        if target and target["user_id"] == 1:
            print(f"user_id = 1 is already mapped to {email}!")
            return

        if target:
            old_uid = target["user_id"]
            print(f"Found existing user_id={old_uid} for {email}. Merging into user_id=1...")

            # Move any newly created data from old_uid -> 1
            for tbl in [
                "test_attempts",
                "pyq_test_attempts",
                "practice_sessions",
                "custom_mock_tests",
                "reported_questions",
                "mock_tests",
            ]:
                cur.execute(f"UPDATE {tbl} SET user_id = 1 WHERE user_id = %s", (old_uid,))

            # Move bookmarks avoiding PK collision
            cur.execute(
                """
                DELETE FROM question_bookmarks
                WHERE user_id = %s
                  AND question_id IN (SELECT question_id FROM (SELECT question_id FROM question_bookmarks WHERE user_id = 1) x)
                """,
                (old_uid,),
            )
            cur.execute("UPDATE question_bookmarks SET user_id = 1 WHERE user_id = %s", (old_uid,))

            # Clear unique fields on old row before copying to user_id=1
            cur.execute(
                "UPDATE users SET email = NULL, supabase_uid = NULL, username = %s WHERE user_id = %s",
                (f"_merged_{old_uid}", old_uid),
            )
            cur.execute(
                """
                UPDATE users
                SET username = %s, name = %s, email = %s, supabase_uid = %s, avatar_url = %s
                WHERE user_id = 1
                """,
                (
                    target["email"][:100],
                    target["name"],
                    target["email"],
                    target["supabase_uid"],
                    target["avatar_url"],
                ),
            )
            cur.execute("DELETE FROM users WHERE user_id = %s", (old_uid,))
            conn.commit()
            print(f"Successfully merged user_id={old_uid} into user_id=1 for {email}!")
        else:
            # Pre-bind user_id=1 before first login
            cur.execute(
                "UPDATE users SET username = %s, email = %s WHERE user_id = 1",
                (email[:100], email),
            )
            conn.commit()
            print(f"Pre-bound user_id=1 to {email}. First login with {email} will claim user_id=1!")

        cur.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Map user_id=1 to your login email")
    parser.add_argument("--email", required=True, help="Email address of your primary account")
    args = parser.parse_args()
    claim_user1(args.email)
