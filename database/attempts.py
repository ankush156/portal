"""
Write/update path for test_attempts and test_attempt_answers.

insert_attempt        — computes aggregate stats and persists the attempt.
insert_attempt_answers — bulk-inserts one row per question.
update_watch_out      — patches a single answer's is_watch_out flag,
                        used when the user toggles it during post-submit
                        review (immediate PATCH, not batched with submit).
"""

import uuid
from datetime import datetime, timezone

from database.database import bulk_execute_values, is_postgres



# Scoring constants — kept in sync with the frontend (test.js).
# If these change, update both places.
MARKS_CORRECT   =  2.0
MARKS_INCORRECT = -0.5


def _parse_iso(iso_str):
    """
    Parses an ISO 8601 string (with or without trailing Z) into a
    naive UTC datetime suitable for MySQL DATETIME columns.
    """
    return datetime.fromisoformat(iso_str.replace("Z", "+00:00")).replace(tzinfo=None)


def insert_attempt(conn, test_id, user_id, started_at, time_taken, answers, total_questions, marks_correct=MARKS_CORRECT, marks_incorrect=MARKS_INCORRECT):
    """
    Computes aggregate stats from the answers list, persists the
    test_attempts row, and returns a tuple of computed values so the
    route can build the response without a second SELECT.

    answers — list of dicts (already model_dump()'d AttemptAnswerIn).
    """

    correct_count   = sum(1 for a in answers if a["is_correct"])
    incorrect_count = sum(
        1 for a in answers
        if a["selected_answer"] is not None and not a["is_correct"]
    )
    unanswered_count = sum(1 for a in answers if a["selected_answer"] is None)

    score = round(
        (correct_count * marks_correct) + (incorrect_count * marks_incorrect),
        2,
    )

    attempted = correct_count + incorrect_count
    accuracy = round((correct_count / attempted) * 100, 2) if attempted > 0 else 0.0
    completion_rate = round((attempted / total_questions) * 100, 2) if total_questions > 0 else 0.0

    attempt_id = str(uuid.uuid4())
    cursor = conn.cursor()

    try:
        cursor.execute(
            """
            INSERT INTO test_attempts (
                attempt_id, test_id, user_id,
                started_at, time_taken,
                score, correct_count, incorrect_count, unanswered_count,
                total_questions, accuracy, completion_rate
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                attempt_id,
                test_id,
                user_id,
                _parse_iso(started_at),
                time_taken,
                score,
                correct_count,
                incorrect_count,
                unanswered_count,
                total_questions,
                accuracy,
                completion_rate,
            ),
        )


        return (
            attempt_id,
            score,
            correct_count,
            incorrect_count,
            unanswered_count,
            accuracy,
            completion_rate,
        )

    finally:
        cursor.close()


def insert_attempt_answers(conn, attempt_id, answers):
    """
    Bulk-inserts one test_attempt_answers row per question.

    Every question — including unanswered ones — gets a row so that
    time_spent_seconds is recorded and aggregate counts stay consistent.
    """

    cursor = conn.cursor()

    try:
        rows = [
            (
                attempt_id,
                a["question_id"],
                a["selected_answer"],
                a["is_correct"],
                a["was_marked_review"],
                a["is_watch_out"],
                a["time_spent_seconds"],
            )
            for a in answers
        ]

        bulk_execute_values(
            conn,
            cursor,
            pg_sql="""
                INSERT INTO test_attempt_answers (
                    attempt_id, question_id,
                    selected_answer, is_correct,
                    was_marked_review, is_watch_out,
                    time_spent_seconds
                )
                VALUES %s
            """,
            mysql_sql="""
                INSERT INTO test_attempt_answers (
                    attempt_id, question_id,
                    selected_answer, is_correct,
                    was_marked_review, is_watch_out,
                    time_spent_seconds
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            rows=rows,
        )


    finally:
        cursor.close()


def update_watch_out(conn, attempt_id, question_id, is_watch_out):
    """
    Updates is_watch_out on a single already-persisted answer row.
    Returns True if a row was found and updated, False otherwise.

    Called by the PATCH endpoint when the user toggles watch-out
    during the post-submit review screen.
    """

    cursor = conn.cursor()

    try:
        cursor.execute(
            """
            UPDATE test_attempt_answers
            SET is_watch_out = %s
            WHERE attempt_id = %s AND question_id = %s
            """,
            (is_watch_out, attempt_id, question_id),
        )


        return cursor.rowcount > 0

    finally:
        cursor.close()


def get_attempt(conn, attempt_id):
    """
    Returns the top-level attempt stats plus a list of every answer row
    for that attempt. Used by GET /api/attempts/{attempt_id} to serve
    the analysis page with all the data it needs in one call.

    Returns None if the attempt_id doesn't exist.
    """

    cursor = conn.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT
                ta.attempt_id,
                ta.test_id,
                ta.user_id,
                ta.started_at,
                ta.time_taken,
                ta.score,
                ta.correct_count,
                ta.incorrect_count,
                ta.unanswered_count,
                ta.total_questions,
                ta.accuracy,
                ta.completion_rate
            FROM test_attempts ta
            WHERE ta.attempt_id = %s
            """,
            (attempt_id,),
        )

        attempt = cursor.fetchone()
        if not attempt:
            return None

        # Convert datetime to ISO string for JSON serialisation
        if attempt["started_at"]:
            attempt["started_at"] = attempt["started_at"].isoformat()

        cursor.execute(
            """
            SELECT
                question_id,
                selected_answer,
                is_correct,
                was_marked_review,
                is_watch_out,
                time_spent_seconds
            FROM test_attempt_answers
            WHERE attempt_id = %s
            """,
            (attempt_id,),
        )

        attempt["answers"] = cursor.fetchall()
        return attempt

    finally:
        cursor.close()


def get_test_attempts_history(conn, test_id, user_id=1):
    """
    Returns a lightweight ordered list of all attempts for a given
    (test_id, user_id) pair, newest first. Used to populate the
    attempt-history dropdown on the analysis page.

    Each row: { attempt_id, started_at, score, time_taken, total_questions }
    """

    cursor = conn.cursor(dictionary=True)

    try:
        cursor.execute(
            """
            SELECT
                attempt_id,
                started_at,
                score,
                time_taken,
                total_questions,
                accuracy
            FROM test_attempts
            WHERE test_id = %s AND user_id = %s
            ORDER BY started_at DESC
            """,
            (test_id, user_id),
        )

        rows = cursor.fetchall()
        for row in rows:
            if row["started_at"]:
                row["started_at"] = row["started_at"].isoformat()
        return rows

    finally:
        cursor.close()


def get_all_user_attempts(conn, user_id=1, limit=15, offset=0):
    """
    Returns all attempts across all tests for a given user.
    Joins with tests and subjects to build a descriptive title.
    Supports pagination.
    """

    cursor = conn.cursor(dictionary=True)

    try:
        fields = "mt.mock_name"
        joins = ""
        if is_postgres(conn):
            fields = """COALESCE(r.config_snapshot->>'title',mt.mock_name) AS mock_name,
                r.source_segment_id AS companion_segment_id, sp.title AS plan_title,
                r.attempt_no AS companion_attempt_no,
                (ts.mock_test_id IS NULL OR (mt.is_active AND EXISTS (
                    SELECT FROM mock_collections mc WHERE mc.id=mt.collection_id AND mc.active
                    AND (mc.owner_id=ta.user_id OR EXISTS (SELECT FROM mock_collection_members mm
                        WHERE mm.collection_id=mc.id AND mm.user_id=ta.user_id AND mm.role IN ('admin','member')))
                ))) AS can_retry,
                (r.config_snapshot->>'positive')::float * ta.total_questions AS max_marks"""
            joins = """LEFT JOIN (
                SELECT attempt_id,source_segment_id,config_snapshot,
                    row_number() OVER (PARTITION BY source_segment_id ORDER BY started_at,run_id) AS attempt_no
                FROM study_segment_mock_runs WHERE user_id=%s AND run_status='submitted'
            ) r ON r.attempt_id=ta.attempt_id
            LEFT JOIN study_plans sp ON sp.plan_id=r.config_snapshot->>'plan_id'
                AND EXISTS (SELECT 1 FROM study_plan_members m WHERE m.plan_id=sp.plan_id AND m.user_id=ta.user_id)"""
        params = (user_id,user_id,limit,offset) if joins else (user_id,limit,offset)
        cursor.execute(
            f"""
            SELECT
                ta.attempt_id,
                ta.test_id,
                ta.started_at,
                ta.time_taken,
                ta.score,
                ta.correct_count,
                ta.incorrect_count,
                ta.unanswered_count,
                ta.total_questions,
                ta.accuracy,
                ta.completion_rate,
                COALESCE(s.name,'Mock / Full Paper') as subject_name,
                ss.name as sub_subject_name,
                t.name as topic_name,
                {fields}
            FROM test_attempts ta
            JOIN tests ts ON ta.test_id = ts.test_id
            LEFT JOIN subjects s ON ts.subject_id = s.subject_id
            LEFT JOIN sub_subjects ss ON ts.sub_subject_id = ss.sub_subject_id
            LEFT JOIN topics t ON ts.topic_id = t.topic_id
            LEFT JOIN mock_tests mt ON ts.mock_test_id = mt.mock_test_id
            {joins}
            WHERE ta.user_id = %s
            ORDER BY ta.started_at DESC,ta.attempt_id DESC
            LIMIT %s OFFSET %s
            """,
            params
        )

        rows = cursor.fetchall()
        for row in rows:
            if row["started_at"]:
                row["started_at"] = row["started_at"].isoformat()
        return rows

    finally:
        cursor.close()


# ============================================================
# ADAPTIVE QUESTION SCORE UPDATE
# ============================================================

# Subjects that use the 25-second fast-answer threshold.
# All other subjects fall back to 40 seconds.
_SHORT_THRESHOLD_SUBJECTS = {"english", "gs"}

# Score boundaries
_SCORE_CORRECT_MAX   = 100
_SCORE_INCORRECT     = 10
_SCORE_MIN           = 60   # floor for correct answers with heavy time penalty


def _compute_attempt_score(is_correct: bool, time_spent: int, subject_name: str) -> float:
    """
    Computes the score (10–100) for a single question answer.

    Decay rule for correct answers that exceed the time threshold:
      - First 15 seconds over threshold  → -2 pts per second
      - Each additional second over that  → -1 pt per second
      - Minimum score: 60

    Args:
        is_correct:    Whether the user selected the right answer.
        time_spent:    Seconds the user spent on this question.
        subject_name:  Subject name (used to pick the time threshold).
    """
    if not is_correct:
        return float(_SCORE_INCORRECT)

    # Determine threshold based on subject
    threshold = 25 if subject_name.strip().lower() in _SHORT_THRESHOLD_SUBJECTS else 40

    if time_spent <= threshold:
        return float(_SCORE_CORRECT_MAX)

    over = time_spent - threshold

    # First 15 s over → 2 pts per second; remainder → 1 pt per second
    fast_seconds = min(over, 15)
    slow_seconds = max(0, over - 15)
    penalty = (fast_seconds * 2) + (slow_seconds * 1)

    return float(max(_SCORE_MIN, _SCORE_CORRECT_MAX - penalty))


def update_question_scores(conn, answers: list[dict]) -> None:
    """
    After a test submission, update every question that appeared in the test:

    - attempt_count  → incremented for ALL questions (answered or not).
                       A question appearing in a test counts as an attempt.
    - score          → recalculated only for ANSWERED questions using a
                       running average. Unanswered questions carry no signal
                       so their score is left unchanged.

    Formula for answered questions:
        new_score = (old_score * old_count + attempt_score) / (old_count + 1)

    Args:
        conn:    Active DB connection (already in a transaction).
        answers: List of answer dicts (from AttemptAnswerIn.model_dump()).
                 Must include: question_id, is_correct, time_spent_seconds,
                 selected_answer.
    """
    if not answers:
        return

    all_question_ids = [a["question_id"] for a in answers]
    fmt = ",".join(["%s"] * len(all_question_ids))

    cursor = conn.cursor(dictionary=True)
    try:
        # Fetch current score, attempt_count, and subject for every question
        # in the test — including unanswered ones.
        cursor.execute(
            f"""
            SELECT
                q.question_id,
                q.score,
                q.attempt_count,
                s.name AS subject_name
            FROM questions q
            JOIN subjects s ON q.subject_id = s.subject_id
            WHERE q.question_id IN ({fmt})
            """,
            all_question_ids,
        )
        rows = {r["question_id"]: r for r in cursor.fetchall()}

        # Two separate update lists:
        #   score_updates  — answered questions: new score + new count
        #   count_only_ids — unanswered questions: count++ only
        score_updates  = []   # (new_score, new_count, question_id)
        count_only_ids = []   # question_ids

        for ans in answers:
            qid = ans["question_id"]
            if qid not in rows:
                continue
            row = rows[qid]
            old_count = int(row["attempt_count"])

            if ans.get("selected_answer") is not None:
                # Answered: recalculate adaptive difficulty score
                attempt_score = _compute_attempt_score(
                    is_correct=ans["is_correct"],
                    time_spent=ans.get("time_spent_seconds", 0),
                    subject_name=row["subject_name"],
                )
                old_score = float(row["score"])
                new_score = round(
                    (old_score * old_count + attempt_score) / (old_count + 1), 2
                )
                score_updates.append((new_score, old_count + 1, qid))
            else:
                # Unanswered: only bump the counter
                count_only_ids.append(qid)

        # Bulk update answered questions (score + count)
        if score_updates:
            if is_postgres(conn):
                from psycopg2.extras import execute_values

                execute_values(
                    cursor,
                    """
                    UPDATE questions AS q
                    SET score = v.score, attempt_count = v.cnt
                    FROM (VALUES %s) AS v(score, cnt, qid)
                    WHERE q.question_id = v.qid
                    """,
                    score_updates,
                    page_size=200,
                )
            else:
                cursor.executemany(
                    "UPDATE questions SET score = %s, attempt_count = %s WHERE question_id = %s",
                    score_updates,
                )

        # Bulk update unanswered questions (count only)
        if count_only_ids:
            fmt2 = ",".join(["%s"] * len(count_only_ids))
            cursor.execute(
                f"UPDATE questions SET attempt_count = attempt_count + 1 WHERE question_id IN ({fmt2})",
                count_only_ids,
            )

        # conn is committed by the caller (route handler)

    finally:
        cursor.close()
