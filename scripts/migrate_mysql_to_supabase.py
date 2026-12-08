"""
Migrates all live application & PYQ data from local MySQL (`Questions`)
into Supabase PostgreSQL (`DATABASE_URL`), skipping raw staging tables
(`pyq_solutions_html`, `submited_test`) so the dataset fits comfortably
inside Supabase's 500 MB free tier (~172 MB).

Usage:
    1. Set DATABASE_URL in .env (or environment) to your Supabase Postgres URI.
    2. Run:
       python scripts/migrate_mysql_to_supabase.py
"""

import argparse
import json
import os
import sys
import time

import mysql.connector
import psycopg2
from psycopg2.extras import execute_values

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

# Allow running from project root or scripts/
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from database.database import PgConnectionWrapper
from database.models import _create_tables_postgres


# Tables in strict foreign-key dependency order
TABLES_IN_ORDER = [
    ("users", ("user_id",)),
    ("subjects", ("subject_id",)),
    ("sub_subjects", ("sub_subject_id",)),
    ("topics", ("topic_id",)),
    ("sub_topics", ("sub_topic_id",)),
    ("questions", ("question_id",)),
    ("mock_tests", ("mock_test_id",)),
    ("mock_test_questions", ("mock_test_id", "question_id")),
    ("tests", ("test_id",)),
    ("test_questions", ("test_id", "question_id")),
    ("test_attempts", ("attempt_id",)),
    ("test_attempt_answers", ("attempt_id", "question_id")),
    ("question_bookmarks", ("user_id", "question_id")),
    ("practice_sessions", ("session_id",)),
    ("practice_session_questions", ("session_id", "question_id")),
    ("practice_answers", ("session_id", "question_id")),
    ("reported_questions", ("report_id",)),
    ("custom_mock_tests", ("custom_mock_test_id",)),
    ("custom_mock_test_questions", ("custom_mock_test_id", "question_id")),
    ("pyq_tests", ("test_id",)),
    ("pyq_questions", ("question_id",)),
    ("pyq_solutions", ("question_id",)),
    ("pyq_test_attempts", ("attempt_id",)),
    ("pyq_test_attempt_answers", ("attempt_id", "question_id")),
]

BOOL_COLUMNS = {
    "is_active",
    "is_correct",
    "was_marked_review",
    "is_watch_out",
}

JSON_COLUMNS = {
    "content_json",
    "options_json",
    "explanation_json",
    "content_json_hi",
    "options_json_hi",
    "explanation_json_hi",
    "stats_json",
    "tags_json",
    "global_concept",
}

SERIAL_SEQUENCES = [
    ("users", "user_id"),
    ("subjects", "subject_id"),
    ("sub_subjects", "sub_subject_id"),
    ("topics", "topic_id"),
    ("sub_topics", "sub_topic_id"),
]


def _normalize_value(col_name: str, val):
    if val is None:
        return None
    if col_name in BOOL_COLUMNS:
        return bool(val)
    if col_name in JSON_COLUMNS:
        if isinstance(val, (dict, list)):
            return json.dumps(val, ensure_ascii=False)
        if isinstance(val, str):
            stripped = val.strip()
            if not stripped:
                return None
            # Validate JSON string; pass through valid JSON
            json.loads(stripped)
            return stripped
    return val


def migrate(target_url: str, batch_size: int = 500):
    if "sslmode=" not in target_url and "localhost" not in target_url and "127.0.0.1" not in target_url:
        sep = "&" if "?" in target_url else "?"
        target_url = f"{target_url}{sep}sslmode=require"

    print("Connecting to local MySQL...")
    my_conn = mysql.connector.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", 3306)),
        database=os.getenv("DB_NAME", "Questions"),
        user=os.getenv("DB_USER", "root"),
        password=os.getenv("DB_PASSWORD", "root"),
        charset="utf8mb4",
        collation="utf8mb4_unicode_ci",
    )

    print("Connecting to Supabase PostgreSQL...")
    pg_raw = psycopg2.connect(target_url)
    pg_conn = PgConnectionWrapper(pg_raw)

    try:
        print("Creating PostgreSQL schema (if not exists)...")
        pg_cur = pg_conn.cursor()
        _create_tables_postgres(pg_cur)
        pg_conn.commit()
        pg_cur.close()

        my_cur = my_conn.cursor(dictionary=True)

        t_start = time.time()
        for table_name, pk_cols in TABLES_IN_ORDER:
            my_cur.execute(f"SELECT COUNT(*) AS cnt FROM `{table_name}`")
            total_rows = my_cur.fetchone()["cnt"]
            if total_rows == 0:
                print(f"  [skip] {table_name}: 0 rows")
                continue

            # Fetch column names from MySQL
            my_cur.execute(f"SELECT * FROM `{table_name}` LIMIT 1")
            sample = my_cur.fetchone()
            cols = list(sample.keys())
            cols_sql = ", ".join(cols)
            conflict_sql = ", ".join(pk_cols)

            insert_sql = (
                f"INSERT INTO {table_name} ({cols_sql}) VALUES %s "
                f"ON CONFLICT ({conflict_sql}) DO NOTHING"
            )

            print(f"  [copy] {table_name}: {total_rows} rows...", end="", flush=True)
            t0 = time.time()

            offset = 0
            pg_cur = pg_conn.cursor()
            while offset < total_rows:
                my_cur.execute(
                    f"SELECT {cols_sql} FROM `{table_name}` ORDER BY {conflict_sql} LIMIT %s OFFSET %s",
                    (batch_size, offset),
                )
                rows = my_cur.fetchall()
                if not rows:
                    break

                values = [
                    tuple(_normalize_value(c, r[c]) for c in cols)
                    for r in rows
                ]
                execute_values(pg_cur, insert_sql, values, page_size=batch_size)
                pg_conn.commit()
                offset += len(rows)

            pg_cur.close()
            print(f" done ({time.time() - t0:.1f}s)")

        print("Resetting PostgreSQL SERIAL sequences...")
        pg_cur = pg_conn.cursor()
        for table_name, id_col in SERIAL_SEQUENCES:
            pg_cur.execute(
                f"SELECT setval(pg_get_serial_sequence('{table_name}', '{id_col}'), "
                f"COALESCE((SELECT MAX({id_col}) FROM {table_name}), 1), true)"
            )
        pg_conn.commit()
        pg_cur.close()
        my_cur.close()

        print(f"\nMigration complete in {time.time() - t_start:.1f}s!")

    finally:
        my_conn.close()
        pg_conn.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Migrate MySQL Questions DB to Supabase PostgreSQL")
    parser.add_argument(
        "--target-url",
        default=os.getenv("DATABASE_URL", "").strip(),
        help="Supabase PostgreSQL connection URI (defaults to DATABASE_URL env var)",
    )
    parser.add_argument("--batch-size", type=int, default=500)
    args = parser.parse_args()

    if not args.target_url:
        print("ERROR: Please set DATABASE_URL in .env or pass --target-url", file=sys.stderr)
        sys.exit(1)

    migrate(args.target_url, batch_size=args.batch_size)
