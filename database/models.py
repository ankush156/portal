import uuid
import re
import hashlib

from database.database import get_db_connection, is_postgres


# ============================================================
# QUESTION NORMALIZATION / HASHING
# ============================================================

def normalize_question(text):
    """
    Normalizes question text for duplicate comparison:
    strips whitespace, collapses internal whitespace, lowercases.
    """

    return re.sub(r"\s+", " ", text.strip().lower())


def hash_question(text):
    """
    Returns a SHA-256 hex digest of the normalized question text.
    Stored in an indexed column so duplicate checks stay fast
    even on large tables.
    """

    return hashlib.sha256(
        normalize_question(text).encode("utf-8")
    ).hexdigest()


# ============================================================
# CREATE TABLES
# ============================================================

def create_tables():
    """
    Creates all tables for the question bank if they don't
    already exist.
    """

    with get_db_connection() as conn:

        cursor = conn.cursor()

        if is_postgres(conn):
            _create_tables_postgres(cursor)
            cursor.close()
            conn.commit()
            print("All PostgreSQL tables created (or already exist.)")
            return

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS subjects (
                subject_id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(255) NOT NULL,

                UNIQUE KEY uniq_subject_name (name)
            )
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS sub_subjects (
                sub_subject_id INT AUTO_INCREMENT PRIMARY KEY,
                subject_id INT NOT NULL,
                name VARCHAR(255) NOT NULL,

                FOREIGN KEY (subject_id)
                    REFERENCES subjects(subject_id),

                UNIQUE KEY uniq_sub_subject (subject_id, name)
            )
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS topics (
                topic_id INT AUTO_INCREMENT PRIMARY KEY,
                sub_subject_id INT NOT NULL,
                name VARCHAR(255) NOT NULL,

                FOREIGN KEY (sub_subject_id)
                    REFERENCES sub_subjects(sub_subject_id),

                UNIQUE KEY uniq_topic (sub_subject_id, name)
            )
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS sub_topics (
                sub_topic_id INT AUTO_INCREMENT PRIMARY KEY,
                topic_id INT NOT NULL,
                name VARCHAR(255) NOT NULL,

                FOREIGN KEY (topic_id)
                    REFERENCES topics(topic_id),

                UNIQUE KEY uniq_sub_topic (topic_id, name)
            )
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS questions (
                question_id CHAR(36) PRIMARY KEY,

                subject_id INT NOT NULL,
                sub_subject_id INT NOT NULL,
                topic_id INT NOT NULL,
                sub_topic_id INT NOT NULL,

                -- Legacy flat columns (kept for backward compat during migration)
                question TEXT NOT NULL,
                question_hash CHAR(64) NOT NULL,

                option_a TEXT NOT NULL,
                option_b TEXT NOT NULL,
                option_c TEXT NOT NULL,
                option_d TEXT NOT NULL,

                correct_answer ENUM('a', 'b', 'c', 'd', 'e') NOT NULL,

                explanation TEXT,

                -- Structured JSON columns
                question_type VARCHAR(50) DEFAULT 'standard',
                content_json JSON,
                options_json JSON,
                explanation_json JSON,

                user_added_explanation TEXT,
                user_added_explanation_updated_at TIMESTAMP NULL,

                user_given_rating INT DEFAULT 15,
                user_given_rating_updated_at TIMESTAMP NULL,

                score DECIMAL(5,2) DEFAULT 60.00,
                attempt_count INT DEFAULT 0,

                source VARCHAR(255),
                asked_in VARCHAR(255),
                is_active BOOLEAN DEFAULT TRUE,

                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                FOREIGN KEY (subject_id)
                    REFERENCES subjects(subject_id),

                FOREIGN KEY (sub_subject_id)
                    REFERENCES sub_subjects(sub_subject_id),

                FOREIGN KEY (topic_id)
                    REFERENCES topics(topic_id),

                FOREIGN KEY (sub_topic_id)
                    REFERENCES sub_topics(sub_topic_id),

                UNIQUE KEY uniq_question_per_sub_topic (
                    sub_topic_id,
                    question_hash
                )
            )
        """)

        # Safely add new columns to the questions table if they don't exist.
        # This handles the case where the table already exists from an older
        # version of the schema (non-destructive migration).
        _safe_add_columns(cursor, conn)

        # --------------------------------------------------------
        # USERS
        # --------------------------------------------------------
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS users (
                user_id   INT AUTO_INCREMENT PRIMARY KEY,
                username  VARCHAR(100) NOT NULL,
                name      VARCHAR(255) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                UNIQUE KEY uniq_username (username)
            )
        """)

        # --------------------------------------------------------
        # MOCK TESTS  (predefined structured tests)
        # --------------------------------------------------------
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS mock_tests (
                mock_test_id   CHAR(36) PRIMARY KEY,
                mock_name      VARCHAR(500) NOT NULL,
                category       VARCHAR(255) NOT NULL,
                subject_id     INT NOT NULL,
                total_questions INT NOT NULL,
                is_active      BOOLEAN DEFAULT TRUE,
                created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                FOREIGN KEY (subject_id)
                    REFERENCES subjects(subject_id)
            )
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS mock_test_questions (
                mock_test_id CHAR(36) NOT NULL,
                question_id  CHAR(36) NOT NULL,
                sequence     INT NOT NULL,

                PRIMARY KEY (mock_test_id, question_id),

                FOREIGN KEY (mock_test_id)
                    REFERENCES mock_tests(mock_test_id),
                FOREIGN KEY (question_id)
                    REFERENCES questions(question_id)
            )
        """)

        # --------------------------------------------------------
        # TESTS  (the generated test template / blueprint)
        # --------------------------------------------------------
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS tests (
                test_id        CHAR(36) PRIMARY KEY,
                subject_id     INT NOT NULL,
                sub_subject_id INT,
                topic_id       INT,
                sub_topic_id   INT,
                question_count INT NOT NULL,
                mock_test_id   CHAR(36) NULL,
                created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                FOREIGN KEY (subject_id)
                    REFERENCES subjects(subject_id),
                FOREIGN KEY (sub_subject_id)
                    REFERENCES sub_subjects(sub_subject_id),
                FOREIGN KEY (topic_id)
                    REFERENCES topics(topic_id),
                FOREIGN KEY (sub_topic_id)
                    REFERENCES sub_topics(sub_topic_id)
            )
        """)

        # --------------------------------------------------------
        # TEST_QUESTIONS  (snapshot of the exact question set)
        # --------------------------------------------------------
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS test_questions (
                test_id     CHAR(36) NOT NULL,
                question_id CHAR(36) NOT NULL,
                sequence    INT NOT NULL,

                PRIMARY KEY (test_id, question_id),

                FOREIGN KEY (test_id)
                    REFERENCES tests(test_id),
                FOREIGN KEY (question_id)
                    REFERENCES questions(question_id)
            )
        """)

        # --------------------------------------------------------
        # TEST_ATTEMPTS
        # --------------------------------------------------------
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS test_attempts (
                attempt_id       CHAR(36) PRIMARY KEY,
                test_id          CHAR(36) NOT NULL,
                user_id          INT NOT NULL,

                started_at       DATETIME,
                time_taken       INT NOT NULL DEFAULT 0,

                score           DECIMAL(8, 2) NOT NULL,
                correct_count   INT NOT NULL,
                incorrect_count INT NOT NULL,
                unanswered_count INT NOT NULL,
                total_questions INT NOT NULL,

                accuracy        DECIMAL(5, 2) NOT NULL,
                completion_rate DECIMAL(5, 2) NOT NULL,

                FOREIGN KEY (test_id)
                    REFERENCES tests(test_id),
                FOREIGN KEY (user_id)
                    REFERENCES users(user_id)
            )
        """)

        # --------------------------------------------------------
        # TEST_ATTEMPT_ANSWERS
        # --------------------------------------------------------
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS test_attempt_answers (
                attempt_id         CHAR(36) NOT NULL,
                question_id        CHAR(36) NOT NULL,

                selected_answer    ENUM('a','b','c','d','e'),
                is_correct         BOOLEAN NOT NULL DEFAULT FALSE,

                was_marked_review  BOOLEAN NOT NULL DEFAULT FALSE,
                is_watch_out       BOOLEAN NOT NULL DEFAULT FALSE,

                time_spent_seconds INT NOT NULL DEFAULT 0,

                PRIMARY KEY (attempt_id, question_id),

                FOREIGN KEY (attempt_id)
                    REFERENCES test_attempts(attempt_id),
                FOREIGN KEY (question_id)
                    REFERENCES questions(question_id)
            )
        """)

        # --------------------------------------------------------
        # QUESTION_BOOKMARKS
        # --------------------------------------------------------
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS question_bookmarks (
                user_id     INT NOT NULL,
                question_id CHAR(36) NOT NULL,
                test_id     CHAR(36) NULL,
                created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (user_id, question_id),

                FOREIGN KEY (user_id)
                    REFERENCES users(user_id),
                FOREIGN KEY (question_id)
                    REFERENCES questions(question_id),
                FOREIGN KEY (test_id)
                    REFERENCES tests(test_id)
            )
        """)

        # --------------------------------------------------------
        # PRACTICE SESSIONS
        # --------------------------------------------------------
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS practice_sessions (
                session_id CHAR(36) PRIMARY KEY,
                user_id INT NOT NULL,
                subject_id INT NULL,
                sub_subject_id INT NULL,
                topic_id INT NULL,
                sub_topic_id INT NULL,
                started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                ended_at TIMESTAMP NULL,
                
                FOREIGN KEY (user_id) REFERENCES users(user_id)
            )
        """)
        
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS practice_session_questions (
                session_id CHAR(36) NOT NULL,
                question_id CHAR(36) NOT NULL,
                added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                
                PRIMARY KEY (session_id, question_id),
                FOREIGN KEY (session_id) REFERENCES practice_sessions(session_id),
                FOREIGN KEY (question_id) REFERENCES questions(question_id)
            )
        """)
        
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS practice_answers (
                session_id CHAR(36) NOT NULL,
                question_id CHAR(36) NOT NULL,
                selected_answer CHAR(1) NULL,
                is_correct BOOLEAN NULL,
                time_spent_seconds INT DEFAULT 0,
                
                PRIMARY KEY (session_id, question_id),
                FOREIGN KEY (session_id) REFERENCES practice_sessions(session_id),
                FOREIGN KEY (question_id) REFERENCES questions(question_id)
            )
        """)

        # --------------------------------------------------------
        # REPORTED QUESTIONS
        # --------------------------------------------------------
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS reported_questions (
                report_id CHAR(36) PRIMARY KEY,
                question_id CHAR(36) NOT NULL,
                user_id INT NOT NULL,
                reason VARCHAR(255) NOT NULL,
                comments TEXT,
                status ENUM('pending', 'solved') DEFAULT 'pending',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                solved_at TIMESTAMP NULL,
                
                FOREIGN KEY (question_id) REFERENCES questions(question_id),
                FOREIGN KEY (user_id) REFERENCES users(user_id)
            )
        """)

        # --------------------------------------------------------
        # CUSTOM MOCK TESTS (Hand Pick feature)
        # --------------------------------------------------------
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS custom_mock_tests (
                custom_mock_test_id CHAR(36) PRIMARY KEY,
                user_id             INT NOT NULL,
                name                VARCHAR(500) NOT NULL,
                category            VARCHAR(255) NOT NULL,
                subject_id          INT NOT NULL,
                total_questions     INT NOT NULL DEFAULT 0,
                created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                FOREIGN KEY (user_id)     REFERENCES users(user_id),
                FOREIGN KEY (subject_id)  REFERENCES subjects(subject_id)
            )
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS custom_mock_test_questions (
                custom_mock_test_id CHAR(36) NOT NULL,
                question_id         CHAR(36) NOT NULL,
                added_at            TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                PRIMARY KEY (custom_mock_test_id, question_id),

                FOREIGN KEY (custom_mock_test_id)
                    REFERENCES custom_mock_tests(custom_mock_test_id),
                FOREIGN KEY (question_id)
                    REFERENCES questions(question_id)
            )
        """)

        # --------------------------------------------------------
        # COMPANION (Collaborative Study Plans & Split Blocks)
        # --------------------------------------------------------
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS study_plans (
                plan_id     CHAR(36) PRIMARY KEY,
                title       VARCHAR(255) NOT NULL,
                owner_id    INT NOT NULL,
                invite_code VARCHAR(32) NOT NULL,
                invite_role VARCHAR(16) NOT NULL DEFAULT 'viewer',
                timezone    VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
                notes       TEXT NULL,
                created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                UNIQUE KEY uniq_study_plan_invite (invite_code),
                FOREIGN KEY (owner_id) REFERENCES users(user_id) ON DELETE CASCADE
            )
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS study_plan_tasks (
                task_id    CHAR(36) PRIMARY KEY,
                plan_id    CHAR(36) NOT NULL,
                text       VARCHAR(500) NOT NULL,
                is_done    BOOLEAN NOT NULL DEFAULT FALSE,
                created_by INT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                INDEX idx_study_plan_tasks_plan (plan_id),
                FOREIGN KEY (plan_id) REFERENCES study_plans(plan_id) ON DELETE CASCADE,
                FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE CASCADE
            )
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS study_plan_members (
                id        INT AUTO_INCREMENT PRIMARY KEY,
                plan_id   CHAR(36) NOT NULL,
                user_id   INT NOT NULL,
                role      VARCHAR(16) NOT NULL DEFAULT 'viewer',
                joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                UNIQUE KEY uniq_plan_member (plan_id, user_id),
                FOREIGN KEY (plan_id) REFERENCES study_plans(plan_id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
            )
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS study_blocks (
                block_id     CHAR(36) PRIMARY KEY,
                plan_id      CHAR(36) NOT NULL,
                created_by   INT NOT NULL,
                title        VARCHAR(255) NOT NULL,
                block_date   DATE NOT NULL,
                start_minute INT NOT NULL,
                end_minute   INT NOT NULL,
                color        VARCHAR(20) NOT NULL DEFAULT 'green',
                updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

                INDEX idx_study_blocks_plan_date (plan_id, block_date),
                FOREIGN KEY (plan_id) REFERENCES study_plans(plan_id) ON DELETE CASCADE,
                FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE CASCADE
            )
        """)

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS study_block_segments (
                segment_id   CHAR(36) PRIMARY KEY,
                block_id     CHAR(36) NOT NULL,
                position     INT NOT NULL,
                mode         VARCHAR(16) NOT NULL DEFAULT 'study',
                title        VARCHAR(255) NOT NULL,
                start_minute INT NOT NULL,
                end_minute   INT NOT NULL,
                mock_test_id CHAR(36) NULL,
                notes        TEXT NULL,
                question_config TEXT NULL,

                UNIQUE KEY uniq_block_segment_pos (block_id, position),
                FOREIGN KEY (block_id) REFERENCES study_blocks(block_id) ON DELETE CASCADE
            )
        """)

        # Safely add custom_mock_test_id column to the tests table
        _safe_add_column_to_table(cursor, conn, "tests", "custom_mock_test_id", "CHAR(36) NULL")
        _safe_add_column_to_table(cursor, conn, "users", "email", "VARCHAR(255) NULL")
        _safe_add_column_to_table(cursor, conn, "users", "supabase_uid", "VARCHAR(64) NULL")
        _safe_add_column_to_table(cursor, conn, "users", "avatar_url", "TEXT NULL")
        _safe_add_column_to_table(cursor, conn, "users", "phone", "VARCHAR(30) NULL")
        _safe_add_column_to_table(cursor, conn, "mock_tests", "user_id", "INT NOT NULL DEFAULT 1")
        _safe_add_column_to_table(cursor, conn, "question_bookmarks", "note", "TEXT NULL")
        _safe_add_column_to_table(cursor, conn, "question_bookmarks", "mastery_status", "VARCHAR(20) NOT NULL DEFAULT 'review'")
        _safe_add_column_to_table(cursor, conn, "study_plans", "notes", "TEXT NULL")
        _safe_add_column_to_table(cursor, conn, "study_block_segments", "notes", "TEXT NULL")
        _safe_add_column_to_table(cursor, conn, "study_block_segments", "question_config", "TEXT NULL")

        cursor.close()
        conn.commit()

    print("All tables created (or already exist.)")


def _safe_add_column_to_table(cursor, conn, table_name, col_name, col_def):
    """
    Generic helper: safely adds a single column to any table if it doesn't exist.
    Checks information_schema.COLUMNS before issuing ALTER TABLE.
    """
    cursor.execute("""
        SELECT COUNT(*)
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME   = %s
          AND COLUMN_NAME  = %s
    """, (table_name, col_name))
    exists = cursor.fetchone()[0]
    if not exists:
        cursor.execute(
            f"ALTER TABLE `{table_name}` ADD COLUMN `{col_name}` {col_def}"
        )
        print(f"  Added column: {table_name}.{col_name}")


def _safe_add_columns(cursor, conn):
    """
    Safely adds new columns to the questions table if they don't already
    exist. Checks information_schema.COLUMNS before issuing each ALTER TABLE
    so it works on MySQL 5.7+, MySQL 8.0+, and MariaDB without relying on
    the MariaDB-only 'IF NOT EXISTS' ALTER TABLE syntax.
    """
    # List of (column_name, column_definition) to add if missing
    columns_to_add = [
        ("question_type",    "VARCHAR(50) DEFAULT 'standard'"),
        ("content_json",     "JSON"),
        ("options_json",     "JSON"),
        ("explanation_json", "JSON"),
        ("attempt_count",    "INT DEFAULT 0"),
    ]

    # Build allowlist from the same source so it never drifts out of sync
    allowed_columns = {name for name, _ in columns_to_add}

    for col_name, col_def in columns_to_add:
        cursor.execute("""
            SELECT COUNT(*)
            FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME   = 'questions'
              AND COLUMN_NAME  = %s
        """, (col_name,))
        exists = cursor.fetchone()[0]
        if not exists:
            # Guard against injection: col_name must be in our static allowlist
            assert col_name in allowed_columns, f"Unexpected column name: {col_name}"
            cursor.execute(
                f"ALTER TABLE questions ADD COLUMN {col_name} {col_def}"
            )
            print(f"  Added column: {col_name}")



def _create_tables_postgres(cursor):
    """Creates all application and PYQ tables in PostgreSQL (Supabase)."""

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS subjects (
            subject_id SERIAL PRIMARY KEY,
            name VARCHAR(255) NOT NULL UNIQUE
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS sub_subjects (
            sub_subject_id SERIAL PRIMARY KEY,
            subject_id INT NOT NULL REFERENCES subjects(subject_id),
            name VARCHAR(255) NOT NULL,
            UNIQUE (subject_id, name)
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS topics (
            topic_id SERIAL PRIMARY KEY,
            sub_subject_id INT NOT NULL REFERENCES sub_subjects(sub_subject_id),
            name VARCHAR(255) NOT NULL,
            UNIQUE (sub_subject_id, name)
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS sub_topics (
            sub_topic_id SERIAL PRIMARY KEY,
            topic_id INT NOT NULL REFERENCES topics(topic_id),
            name VARCHAR(255) NOT NULL,
            UNIQUE (topic_id, name)
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS questions (
            question_id CHAR(36) PRIMARY KEY,
            subject_id INT NOT NULL REFERENCES subjects(subject_id),
            sub_subject_id INT NOT NULL REFERENCES sub_subjects(sub_subject_id),
            topic_id INT NOT NULL REFERENCES topics(topic_id),
            sub_topic_id INT NOT NULL REFERENCES sub_topics(sub_topic_id),
            question TEXT NOT NULL,
            question_hash CHAR(64) NOT NULL,
            option_a TEXT NOT NULL,
            option_b TEXT NOT NULL,
            option_c TEXT NOT NULL,
            option_d TEXT NOT NULL,
            correct_answer VARCHAR(4) NOT NULL CHECK (correct_answer IN ('a', 'b', 'c', 'd', 'e')),
            explanation TEXT,
            question_type VARCHAR(50) DEFAULT 'standard',
            content_json JSONB,
            options_json JSONB,
            explanation_json JSONB,
            user_added_explanation TEXT,
            user_added_explanation_updated_at TIMESTAMP NULL,
            user_given_rating INT DEFAULT 15,
            user_given_rating_updated_at TIMESTAMP NULL,
            score NUMERIC(5,2) DEFAULT 60.00,
            attempt_count INT DEFAULT 0,
            source VARCHAR(255),
            asked_in VARCHAR(255),
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (sub_topic_id, question_hash)
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS users (
            user_id SERIAL PRIMARY KEY,
            username VARCHAR(100) NOT NULL UNIQUE,
            name VARCHAR(255) NOT NULL,
            email VARCHAR(255) UNIQUE NULL,
            supabase_uid VARCHAR(64) UNIQUE NULL,
            avatar_url TEXT NULL,
            phone VARCHAR(30) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cursor.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(255) UNIQUE NULL")
    cursor.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS supabase_uid VARCHAR(64) UNIQUE NULL")
    cursor.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT NULL")
    cursor.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(30) NULL")

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS mock_tests (
            mock_test_id CHAR(36) PRIMARY KEY,
            user_id INT NOT NULL DEFAULT 1 REFERENCES users(user_id),
            mock_name VARCHAR(500) NOT NULL,
            category VARCHAR(255) NOT NULL,
            subject_id INT NOT NULL REFERENCES subjects(subject_id),
            total_questions INT NOT NULL,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cursor.execute("ALTER TABLE mock_tests ADD COLUMN IF NOT EXISTS user_id INT NOT NULL DEFAULT 1 REFERENCES users(user_id)")

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS mock_test_questions (
            mock_test_id CHAR(36) NOT NULL REFERENCES mock_tests(mock_test_id),
            question_id CHAR(36) NOT NULL REFERENCES questions(question_id),
            sequence INT NOT NULL,
            PRIMARY KEY (mock_test_id, question_id)
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS tests (
            test_id CHAR(36) PRIMARY KEY,
            subject_id INT NULL REFERENCES subjects(subject_id),
            sub_subject_id INT REFERENCES sub_subjects(sub_subject_id),
            topic_id INT REFERENCES topics(topic_id),
            sub_topic_id INT REFERENCES sub_topics(sub_topic_id),
            question_count INT NOT NULL,
            mock_test_id CHAR(36) NULL,
            custom_mock_test_id CHAR(36) NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cursor.execute("ALTER TABLE tests ALTER COLUMN subject_id DROP NOT NULL")

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS test_questions (
            test_id CHAR(36) NOT NULL REFERENCES tests(test_id),
            question_id CHAR(36) NOT NULL REFERENCES questions(question_id),
            sequence INT NOT NULL,
            PRIMARY KEY (test_id, question_id)
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS test_attempts (
            attempt_id CHAR(36) PRIMARY KEY,
            test_id CHAR(36) NOT NULL REFERENCES tests(test_id),
            user_id INT NOT NULL REFERENCES users(user_id),
            started_at TIMESTAMP,
            time_taken INT NOT NULL DEFAULT 0,
            score NUMERIC(8, 2) NOT NULL,
            correct_count INT NOT NULL,
            incorrect_count INT NOT NULL,
            unanswered_count INT NOT NULL,
            total_questions INT NOT NULL,
            accuracy NUMERIC(5, 2) NOT NULL,
            completion_rate NUMERIC(5, 2) NOT NULL
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS test_attempt_answers (
            attempt_id CHAR(36) NOT NULL REFERENCES test_attempts(attempt_id),
            question_id CHAR(36) NOT NULL REFERENCES questions(question_id),
            selected_answer VARCHAR(4) CHECK (selected_answer IN ('a','b','c','d','e')),
            is_correct BOOLEAN NOT NULL DEFAULT FALSE,
            was_marked_review BOOLEAN NOT NULL DEFAULT FALSE,
            is_watch_out BOOLEAN NOT NULL DEFAULT FALSE,
            time_spent_seconds INT NOT NULL DEFAULT 0,
            PRIMARY KEY (attempt_id, question_id)
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS question_bookmarks (
            user_id INT NOT NULL REFERENCES users(user_id),
            question_id CHAR(36) NOT NULL REFERENCES questions(question_id),
            test_id CHAR(36) NULL REFERENCES tests(test_id),
            note TEXT NULL,
            mastery_status VARCHAR(20) NOT NULL DEFAULT 'review',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id, question_id)
        )
    """)
    cursor.execute("ALTER TABLE question_bookmarks ADD COLUMN IF NOT EXISTS note TEXT NULL")
    cursor.execute("ALTER TABLE question_bookmarks ADD COLUMN IF NOT EXISTS mastery_status VARCHAR(20) NOT NULL DEFAULT 'review'")

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS practice_sessions (
            session_id CHAR(36) PRIMARY KEY,
            user_id INT NOT NULL REFERENCES users(user_id),
            subject_id INT NULL,
            sub_subject_id INT NULL,
            topic_id INT NULL,
            sub_topic_id INT NULL,
            started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            ended_at TIMESTAMP NULL
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS practice_session_questions (
            session_id CHAR(36) NOT NULL REFERENCES practice_sessions(session_id),
            question_id CHAR(36) NOT NULL REFERENCES questions(question_id),
            added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (session_id, question_id)
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS practice_answers (
            session_id CHAR(36) NOT NULL REFERENCES practice_sessions(session_id),
            question_id CHAR(36) NOT NULL REFERENCES questions(question_id),
            selected_answer CHAR(1) NULL,
            is_correct BOOLEAN NULL,
            time_spent_seconds INT DEFAULT 0,
            PRIMARY KEY (session_id, question_id)
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS reported_questions (
            report_id CHAR(36) PRIMARY KEY,
            question_id CHAR(36) NOT NULL REFERENCES questions(question_id),
            user_id INT NOT NULL REFERENCES users(user_id),
            reason VARCHAR(255) NOT NULL,
            comments TEXT,
            status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'solved')),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            solved_at TIMESTAMP NULL
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS custom_mock_tests (
            custom_mock_test_id CHAR(36) PRIMARY KEY,
            user_id INT NOT NULL REFERENCES users(user_id),
            name VARCHAR(500) NOT NULL,
            category VARCHAR(255) NOT NULL,
            subject_id INT NOT NULL REFERENCES subjects(subject_id),
            total_questions INT NOT NULL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS custom_mock_test_questions (
            custom_mock_test_id CHAR(36) NOT NULL REFERENCES custom_mock_tests(custom_mock_test_id),
            question_id CHAR(36) NOT NULL REFERENCES questions(question_id),
            added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (custom_mock_test_id, question_id)
        )
    """)

    # PYQ Tables
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS pyq_tests (
            test_id VARCHAR(64) PRIMARY KEY,
            name VARCHAR(500) NOT NULL,
            organisation VARCHAR(50) NULL,
            exam_name VARCHAR(50) NULL,
            tier SMALLINT NULL,
            year SMALLINT NULL,
            held_on DATE NULL,
            shift SMALLINT NULL,
            duration_minutes INT DEFAULT 60,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    from pathlib import Path
    cursor.execute(Path(__file__).with_name("portal_sessions.sql").read_text(encoding="utf-8-sig"))
    cursor.execute("SELECT to_regclass('public.pyq_sessions'),to_regclass('public.pyq_section_minutes')")
    if not all(cursor.fetchone()):
        from pathlib import Path
        cursor.execute(Path(__file__).with_name("pyq_sessions.sql").read_text(encoding="utf-8"))

    cursor.execute("CREATE INDEX IF NOT EXISTS idx_pyq_org_exam ON pyq_tests (organisation, exam_name)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_pyq_year_tier ON pyq_tests (year, tier)")

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS pyq_questions (
            question_id VARCHAR(64) PRIMARY KEY,
            test_id VARCHAR(64) NULL REFERENCES pyq_tests(test_id) ON DELETE CASCADE,
            sec_id VARCHAR(64) NULL,
            section_name VARCHAR(255) NULL,
            topic_id VARCHAR(64) NULL,
            topic_name VARCHAR(255) NULL,
            content_json JSONB NULL,
            comprehensive_en TEXT NULL,
            options_json JSONB NULL,
            content_json_hi JSONB NULL,
            comprehensive_hi TEXT NULL,
            options_json_hi JSONB NULL,
            marks NUMERIC(4,2) DEFAULT 2.00,
            avg_time NUMERIC(8,2) NULL,
            answer_type VARCHAR(64) DEFAULT 'optional',
            ss_no INT NULL,
            qs_no INT NULL,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cursor.execute("ALTER TABLE pyq_questions ADD COLUMN IF NOT EXISTS ss_no INT NULL")
    cursor.execute("ALTER TABLE pyq_questions ADD COLUMN IF NOT EXISTS qs_no INT NULL")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_pyq_test_id ON pyq_questions (test_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_pyq_section ON pyq_questions (section_name)")

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS pyq_solutions (
            question_id VARCHAR(64) PRIMARY KEY REFERENCES pyq_questions(question_id) ON DELETE CASCADE,
            test_id VARCHAR(64) NOT NULL,
            correct_answer VARCHAR(4) NOT NULL CHECK (correct_answer IN ('a','b','c','d','e')),
            explanation_json JSONB NULL,
            explanation_json_hi JSONB NULL,
            stats_json JSONB NULL,
            tags_json JSONB NULL,
            global_concept JSONB NULL,
            pos_marks NUMERIC(4,2) DEFAULT 2.00,
            neg_marks NUMERIC(4,2) DEFAULT 0.50,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_sol_test_id ON pyq_solutions (test_id)")

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS pyq_test_attempts (
            attempt_id CHAR(36) PRIMARY KEY,
            test_id VARCHAR(64) NOT NULL REFERENCES pyq_tests(test_id) ON DELETE CASCADE,
            user_id INT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
            section_filter VARCHAR(100) NULL,
            started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            submitted_at TIMESTAMP NULL,
            time_taken INT DEFAULT 0,
            score NUMERIC(8,2) DEFAULT 0.00,
            correct_count INT DEFAULT 0,
            incorrect_count INT DEFAULT 0,
            unanswered_count INT DEFAULT 0,
            total_questions INT DEFAULT 0,
            accuracy NUMERIC(5,2) DEFAULT 0.00,
            completion_rate NUMERIC(5,2) DEFAULT 0.00
        )
    """)
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_pyq_att_user_test ON pyq_test_attempts (user_id, test_id)")

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS pyq_test_attempt_answers (
            attempt_id CHAR(36) NOT NULL REFERENCES pyq_test_attempts(attempt_id) ON DELETE CASCADE,
            question_id VARCHAR(64) NOT NULL REFERENCES pyq_questions(question_id) ON DELETE CASCADE,
            selected_answer VARCHAR(4) CHECK (selected_answer IN ('a','b','c','d','e')),
            is_correct BOOLEAN DEFAULT FALSE,
            was_marked_review BOOLEAN DEFAULT FALSE,
            time_spent_seconds INT DEFAULT 0,
            PRIMARY KEY (attempt_id, question_id)
        )
    """)

    # Companion (Collaborative Study Plans & Split Blocks)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS study_plans (
            plan_id CHAR(36) PRIMARY KEY,
            title VARCHAR(255) NOT NULL,
            owner_id INT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
            invite_code VARCHAR(32) NOT NULL UNIQUE,
            invite_role VARCHAR(16) NOT NULL DEFAULT 'viewer' CHECK (invite_role IN ('editor', 'viewer')),
            timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
            notes TEXT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cursor.execute("ALTER TABLE study_plans ADD COLUMN IF NOT EXISTS notes TEXT NULL")

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS study_plan_tasks (
            task_id CHAR(36) PRIMARY KEY,
            plan_id CHAR(36) NOT NULL REFERENCES study_plans(plan_id) ON DELETE CASCADE,
            text VARCHAR(500) NOT NULL,
            is_done BOOLEAN NOT NULL DEFAULT FALSE,
            created_by INT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_study_plan_tasks_plan ON study_plan_tasks (plan_id)")

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS study_plan_members (
            id SERIAL PRIMARY KEY,
            plan_id CHAR(36) NOT NULL REFERENCES study_plans(plan_id) ON DELETE CASCADE,
            user_id INT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
            role VARCHAR(16) NOT NULL DEFAULT 'viewer' CHECK (role IN ('owner', 'editor', 'viewer')),
            joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (plan_id, user_id)
        )
    """)
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_study_plan_members_user ON study_plan_members (user_id)")

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS study_blocks (
            block_id CHAR(36) PRIMARY KEY,
            plan_id CHAR(36) NOT NULL REFERENCES study_plans(plan_id) ON DELETE CASCADE,
            created_by INT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
            title VARCHAR(255) NOT NULL,
            block_date DATE NOT NULL,
            start_minute INT NOT NULL CHECK (start_minute >= 0 AND start_minute < 1440),
            end_minute INT NOT NULL CHECK (end_minute > 0 AND end_minute <= 1440),
            color VARCHAR(20) NOT NULL DEFAULT 'green',
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_study_blocks_plan_date ON study_blocks (plan_id, block_date)")

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS study_block_segments (
            segment_id CHAR(36) PRIMARY KEY,
            block_id CHAR(36) NOT NULL REFERENCES study_blocks(block_id) ON DELETE CASCADE,
            position INT NOT NULL CHECK (position >= 1),
            mode VARCHAR(16) NOT NULL DEFAULT 'study' CHECK (mode IN ('study', 'mock')),
            title VARCHAR(255) NOT NULL,
            start_minute INT NOT NULL,
            end_minute INT NOT NULL,
            mock_test_id CHAR(36) NULL,
            notes TEXT NULL,
            question_config TEXT NULL,
            UNIQUE (block_id, position)
        )
    """)
    cursor.execute("ALTER TABLE study_block_segments DROP CONSTRAINT IF EXISTS study_block_segments_position_check")
    cursor.execute("ALTER TABLE study_block_segments ADD COLUMN IF NOT EXISTS notes TEXT NULL")
    cursor.execute("ALTER TABLE study_block_segments ADD COLUMN IF NOT EXISTS question_config TEXT NULL")

    # Performance indexes for frequent joins, filters, and dashboard queries
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_questions_subject ON questions (subject_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_questions_sub_subject ON questions (sub_subject_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_questions_topic ON questions (topic_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_questions_asked_in ON questions (asked_in)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_questions_source ON questions (source)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_tests_mock_id ON tests (mock_test_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_tests_custom_mock_id ON tests (custom_mock_test_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_test_attempts_user_started ON test_attempts (user_id, started_at DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_test_attempts_test_user_started ON test_attempts (test_id, user_id, started_at DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_practice_sessions_user_ended ON practice_sessions (user_id, ended_at)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_practice_sessions_user_started ON practice_sessions (user_id, started_at DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_reported_q_pending ON reported_questions (question_id, user_id) WHERE status = 'pending'")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_reported_status_created ON reported_questions (status, created_at DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_bookmarks_user_created ON question_bookmarks (user_id, created_at DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_mock_tests_user_active ON mock_tests (user_id, is_active, created_at DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_custom_mock_tests_user ON custom_mock_tests (user_id, created_at DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_pyq_questions_section_test ON pyq_questions (section_name, test_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_pyq_att_user_started ON pyq_test_attempts (user_id, started_at DESC)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_users_lower_username ON users (LOWER(username))")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_users_lower_email ON users (LOWER(email))")


def seed_guest_user():
    with get_db_connection() as conn:
        cursor = conn.cursor()
        if is_postgres(conn):
            cursor.execute(
                "INSERT INTO users (username, name) VALUES ('guest', 'Guest User') ON CONFLICT (username) DO NOTHING"
            )
        else:
            cursor.execute("INSERT IGNORE INTO users (username, name) VALUES ('guest', 'Guest User')")
        cursor.close()
        conn.commit()


# ============================================================
# SUBJECT
# ============================================================

def get_or_create_subject(conn, name):
    """
    Returns subject_id for a subject, creating it if needed.
    """

    name = name.strip()
    name = {"gs": "General Awareness", "englsih": "English", "english": "English",
            "general awareness": "General Awareness"}.get(name.casefold(), name)
    cursor = conn.cursor()

    try:

        cursor.execute(
            "SELECT subject_id FROM subjects WHERE name = %s",
            (name,)
        )

        row = cursor.fetchone()

        if row:
            return row[0]

        if is_postgres(conn):
            cursor.execute(
                "INSERT INTO subjects (name) VALUES (%s) RETURNING subject_id",
                (name,)
            )
            return cursor.fetchone()[0]

        cursor.execute(
            "INSERT INTO subjects (name) VALUES (%s)",
            (name,)
        )

        return cursor.lastrowid

    finally:
        cursor.close()


# ============================================================
# SUB SUBJECT
# ============================================================

def get_or_create_sub_subject(conn, subject_id, name):
    """
    Returns sub_subject_id for a sub-subject under the given
    subject, creating it if needed.
    """

    cursor = conn.cursor()

    try:

        cursor.execute(
            """
            SELECT sub_subject_id
            FROM sub_subjects
            WHERE subject_id = %s AND name = %s
            """,
            (subject_id, name)
        )

        row = cursor.fetchone()

        if row:
            return row[0]

        if is_postgres(conn):
            cursor.execute(
                """
                INSERT INTO sub_subjects (subject_id, name)
                VALUES (%s, %s)
                RETURNING sub_subject_id
                """,
                (subject_id, name)
            )
            return cursor.fetchone()[0]

        cursor.execute(
            """
            INSERT INTO sub_subjects (subject_id, name)
            VALUES (%s, %s)
            """,
            (subject_id, name)
        )

        return cursor.lastrowid

    finally:
        cursor.close()


# ============================================================
# TOPIC
# ============================================================

def get_or_create_topic(conn, sub_subject_id, name):
    """
    Returns topic_id for a topic under the given sub-subject,
    creating it if needed.
    """

    cursor = conn.cursor()

    try:

        cursor.execute(
            """
            SELECT topic_id
            FROM topics
            WHERE sub_subject_id = %s AND name = %s
            """,
            (sub_subject_id, name)
        )

        row = cursor.fetchone()

        if row:
            return row[0]

        if is_postgres(conn):
            cursor.execute(
                """
                INSERT INTO topics (sub_subject_id, name)
                VALUES (%s, %s)
                RETURNING topic_id
                """,
                (sub_subject_id, name)
            )
            return cursor.fetchone()[0]

        cursor.execute(
            """
            INSERT INTO topics (sub_subject_id, name)
            VALUES (%s, %s)
            """,
            (sub_subject_id, name)
        )

        return cursor.lastrowid

    finally:
        cursor.close()


# ============================================================
# SUB TOPIC
# ============================================================

def get_or_create_sub_topic(conn, topic_id, name):
    """
    Returns sub_topic_id for a sub-topic under the given topic,
    creating it if needed.
    """

    cursor = conn.cursor()

    try:

        cursor.execute(
            """
            SELECT sub_topic_id
            FROM sub_topics
            WHERE topic_id = %s AND name = %s
            """,
            (topic_id, name)
        )

        row = cursor.fetchone()

        if row:
            return row[0]

        if is_postgres(conn):
            cursor.execute(
                """
                INSERT INTO sub_topics (topic_id, name)
                VALUES (%s, %s)
                RETURNING sub_topic_id
                """,
                (topic_id, name)
            )
            return cursor.fetchone()[0]

        cursor.execute(
            """
            INSERT INTO sub_topics (topic_id, name)
            VALUES (%s, %s)
            """,
            (topic_id, name)
        )

        return cursor.lastrowid

    finally:
        cursor.close()


# ============================================================
# CHECK DUPLICATE QUESTION
# ============================================================

def question_exists(conn, sub_topic_id, question_text):
    """
    Returns True if the same question (after normalizing for
    case/whitespace) already exists under the given sub-topic.
    Compares via the indexed question_hash column.
    """

    cursor = conn.cursor()

    try:

        cursor.execute(
            """
            SELECT question_id
            FROM questions
            WHERE sub_topic_id = %s AND question_hash = %s
            """,
            (sub_topic_id, hash_question(question_text))
        )

        return cursor.fetchone() is not None

    finally:
        cursor.close()


def get_existing_question_id(conn, sub_topic_id, question_text):
    """
    Returns the question_id of an existing question by hash, or None.
    """
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            SELECT question_id
            FROM questions
            WHERE sub_topic_id = %s AND question_hash = %s
            """,
            (sub_topic_id, hash_question(question_text))
        )
        row = cursor.fetchone()
        return row[0] if row else None
    finally:
        cursor.close()


# ============================================================
# INSERT QUESTION
# ============================================================

def insert_question(conn, data):
    """
    Inserts a question using the existing database connection.
    Returns the generated question_id.

    Supports both the old flat format (option_a/b/c/d + question string)
    and the new structured JSON format (content_json + options_json).
    When the flat fields are provided, this function automatically
    builds the JSON columns too, so both representations stay in sync.
    """
    import json as _json

    question_id = str(uuid.uuid4())

    cursor = conn.cursor()

    try:
        # --- Build JSON columns from incoming data ---

        # question_type defaults to 'standard' unless explicitly provided
        question_type = data.get("question_type", "standard")

        # content_json: use the provided value, or auto-build from flat 'question'
        if data.get("content_json") is not None:
            content_json = _json.dumps(data["content_json"], ensure_ascii=False)
        else:
            content_json = _json.dumps(
                {"text": data["question"]}, ensure_ascii=False
            )

        # options_json: use the provided value, or auto-build from flat option_a/b/c/d
        if data.get("options_json") is not None:
            options_json = _json.dumps(data["options_json"], ensure_ascii=False)
        else:
            options_json = _json.dumps([
                {"id": "a", "text": data["option_a"]},
                {"id": "b", "text": data["option_b"]},
                {"id": "c", "text": data["option_c"]},
                {"id": "d", "text": data["option_d"]},
                *([{"id":"e","text":data["option_e"]}] if data.get("option_e") else []),
            ], ensure_ascii=False)

        # explanation_json: use the provided value, or auto-build from flat 'explanation'
        raw_explanation = data.get("explanation")
        if data.get("explanation_json") is not None:
            explanation_json = _json.dumps(data["explanation_json"], ensure_ascii=False)
        elif raw_explanation:
            explanation_json = _json.dumps(
                [{"type": "text", "content": raw_explanation}],
                ensure_ascii=False,
            )
        else:
            explanation_json = None

        query = """
            INSERT INTO questions (
                question_id,

                subject_id,
                sub_subject_id,
                topic_id,
                sub_topic_id,

                question,
                question_hash,

                option_a,
                option_b,
                option_c,
                option_d,

                correct_answer,

                explanation,
                user_added_explanation,

                question_type,
                content_json,
                options_json,
                explanation_json,

                user_given_rating,
                score,

                source,
                asked_in
            )

            VALUES (
                %s,
                %s, %s, %s, %s,
                %s, %s,
                %s, %s, %s, %s,
                %s,
                %s, %s,
                %s, %s, %s, %s,
                %s, %s,
                %s, %s
            )
        """

        values = (
            question_id,

            data["subject_id"],
            data["sub_subject_id"],
            data["topic_id"],
            data["sub_topic_id"],

            data["question"],
            hash_question(data["question"]),

            data["option_a"],
            data["option_b"],
            data["option_c"],
            data["option_d"],

            data["correct_answer"],

            raw_explanation,
            data.get("user_added_explanation"),

            question_type,
            content_json,
            options_json,
            explanation_json,

            data.get("user_given_rating", 15),
            data.get("score", 60.00),

            data.get("source"),
            data.get("asked_in"),
        )

        cursor.execute(query, values)


        return question_id

    except Exception:

        conn.rollback()

        raise

    finally:
        cursor.close()
