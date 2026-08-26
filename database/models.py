import uuid
import re
import hashlib

from database.database import get_db_connection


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

                correct_answer ENUM('a', 'b', 'c', 'd') NOT NULL,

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

                selected_answer    ENUM('a','b','c','d'),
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

        # Safely add custom_mock_test_id column to the tests table
        _safe_add_column_to_table(cursor, conn, "tests", "custom_mock_test_id", "CHAR(36) NULL")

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



def seed_guest_user():
    with get_db_connection() as conn:
        cursor = conn.cursor()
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

    cursor = conn.cursor()

    try:

        cursor.execute(
            "SELECT subject_id FROM subjects WHERE name = %s",
            (name,)
        )

        row = cursor.fetchone()

        if row:
            return row[0]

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