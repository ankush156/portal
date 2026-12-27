"""
Test-generation and test-retrieval routes.

POST /api/generate-test — generates and persists a test, returns
    test_id (UUID) + questions + next_attempt_no (always 1 for a new
    test). home.js uses these to navigate to /tests/{test_id}?attemptNo=1.

GET /api/tests/{test_id} — returns the question set for an existing
    test + next_attempt_no computed from the current attempt count.
    The test page calls this on load (and again on retake) instead of
    reading from sessionStorage.
"""

from fastapi import APIRouter, Header, Depends, HTTPException, Response
from typing import Optional

from auth import get_current_user
from database.database import get_db_connection, is_postgres
from database.companion_mock import claim_device, fetch_run_test, get_run
from database.ttl_cache import get_or_set
from database.question_bank import get_random_questions
from database.tests import (
    create_test,
    insert_test_questions,
    get_test_questions,
    get_attempt_count,
)
from database.attempts import get_test_attempts_history
from schemas import GenerateTestRequest
from schemas.tests import GenerateTestResponse, GetTestResponse
from schemas.attempts import GetAttemptHistoryResponse, AttemptHistoryItemOut


router = APIRouter(prefix="/api", tags=["tests"])


@router.post("/generate-test", response_model=GenerateTestResponse)
def generate_test(payload: GenerateTestRequest, current_user: dict = Depends(get_current_user)):
    """
    Generates a test from the most specific hierarchy level provided,
    capped at question_count (or fewer if the pool is smaller).

    Persists a `tests` row (UUID PK) and a `test_questions` snapshot,
    then returns the test_id so the frontend can navigate to
    /tests/{test_id}?attemptNo=1 without a second round trip.
    """

    with get_db_connection() as conn:
        questions = get_random_questions(
            conn,
            subject_id=payload.subject_id,
            sub_subject_id=payload.sub_subject_id,
            topic_id=payload.topic_id,
            sub_topic_id=payload.sub_topic_id,
            limit=payload.question_count,
            difficulty=payload.difficulty,
            rating=payload.rating,
            asked_in=payload.asked_in,
            source=payload.source,
            history=payload.history,
            popularity=payload.popularity,
            user_id=current_user["user_id"],
        )

        test_id = create_test(
            conn,
            subject_id=payload.subject_id,
            sub_subject_id=payload.sub_subject_id,
            topic_id=payload.topic_id,
            sub_topic_id=payload.sub_topic_id,
            question_count=len(questions),
        )

        insert_test_questions(
            conn,
            test_id=test_id,
            question_ids=[q["question_id"] for q in questions],
        )

        conn.commit()

    return GenerateTestResponse(
        test_id=test_id,
        next_attempt_no=1,
        questions=questions,
    )


@router.get("/tests/{test_id}", response_model=GetTestResponse)
def get_test(test_id: str, section: Optional[str] = None, current_user: dict = Depends(get_current_user), x_mock_device: str = Header(default="")):
    """
    Returns the question set for an existing test plus next_attempt_no.

    Called by the test page on every load (including retakes) so it
    always has fresh data without relying on sessionStorage. Returns
    404 if the test_id doesn't exist.
    """

    with get_db_connection() as conn:
        if is_postgres(conn):
            scheduled = fetch_run_test(conn,current_user["user_id"],test_id)
            if scheduled:
                claim_device(conn,{"run_status":scheduled["companion"]["status"],"run_id":scheduled["companion"]["runId"]},x_mock_device)
                conn.commit()
                return GetTestResponse(**scheduled)
        questions = get_test_questions(conn, test_id, user_id=current_user["user_id"])

        if not questions:
            # Check if this is a Previous Year Paper (PYQ test)
            cursor = conn.cursor(dictionary=True)
            cursor.execute("SELECT * FROM pyq_tests WHERE test_id = %s", (test_id,))
            pyq = cursor.fetchone()
            if pyq:
                if section:
                    cursor.execute("""
                        SELECT 
                            q.question_id,
                            q.test_id,
                            q.section_name,
                            q.topic_name,
                            q.content_json,
                            q.content_json_hi,
                            q.options_json,
                            q.options_json_hi,
                            COALESCE(s.correct_answer, '') as correct_answer,
                            s.explanation_json,
                            s.explanation_json_hi,
                            q.marks,
                            q.is_active
                        FROM pyq_questions q
                        LEFT JOIN pyq_solutions s ON q.question_id = s.question_id
                        WHERE q.test_id = %s AND q.section_name = %s
                        ORDER BY q.question_id
                    """, (test_id, section))
                else:
                    cursor.execute("""
                        SELECT 
                            q.question_id,
                            q.test_id,
                            q.section_name,
                            q.topic_name,
                            q.content_json,
                            q.content_json_hi,
                            q.options_json,
                            q.options_json_hi,
                            COALESCE(s.correct_answer, '') as correct_answer,
                            s.explanation_json,
                            s.explanation_json_hi,
                            q.marks,
                            q.is_active
                        FROM pyq_questions q
                        LEFT JOIN pyq_solutions s ON q.question_id = s.question_id
                        WHERE q.test_id = %s
                        ORDER BY q.section_name, q.question_id
                    """, (test_id,))

                pyq_qs = cursor.fetchall()
                cursor.close()

                displayName = f"{pyq['name']} [{section}]" if section else pyq["name"]

                return GetTestResponse(
                    test_id=test_id,
                    test_name=displayName,
                    next_attempt_no=1,
                    is_mock_test=True,
                    questions=pyq_qs,
                )
            cursor.close()

            raise HTTPException(
                status_code=404,
                detail=f"Test '{test_id}' not found.",
            )

        attempt_count = get_attempt_count(conn, test_id, user_id=current_user["user_id"])
        
        cursor = conn.cursor(dictionary=True)
        cursor.execute(
            """
            SELECT 
                t.mock_test_id, 
                mt.mock_name,
                s.name as subject_name,
                t_table.name as topic_name
            FROM tests t
            LEFT JOIN mock_tests mt ON t.mock_test_id = mt.mock_test_id
            LEFT JOIN subjects s ON t.subject_id = s.subject_id
            LEFT JOIN topics t_table ON t.topic_id = t_table.topic_id
            WHERE t.test_id = %s
            """, 
            (test_id,)
        )
        test_row = cursor.fetchone()
        cursor.close()

        is_mock_test = False
        test_name = "Practice Test"
        if test_row:
            if test_row["mock_test_id"]:
                is_mock_test = True
                test_name = test_row["mock_name"] or "Mock Test"
            else:
                parts = []
                if test_row["subject_name"]:
                    parts.append(test_row["subject_name"])
                if test_row["topic_name"]:
                    parts.append(test_row["topic_name"])
                if parts:
                    test_name = " - ".join(parts)

    return GetTestResponse(
        test_id=test_id,
        test_name=test_name,
        next_attempt_no=attempt_count + 1,
        is_mock_test=is_mock_test,
        questions=questions,
    )


@router.get("/tests/{test_id}/attempts", response_model=GetAttemptHistoryResponse)
def get_test_attempt_history(test_id: str, current_user: dict = Depends(get_current_user)):
    """
    Returns the full attempt history for a test (newest first).
    Used by the analysis page to populate the history dropdown.
    attempt_no is 1-indexed position in chronological order
    (attempt_no=1 is the oldest, N is the latest).
    """

    with get_db_connection() as conn:
        if is_postgres(conn):
            get_run(conn,current_user["user_id"],test_id=test_id)
        rows = get_test_attempts_history(conn, test_id, user_id=current_user["user_id"])

    if not rows:
        # A test with zero attempts is valid (just started); return empty list
        return GetAttemptHistoryResponse(test_id=test_id, attempts=[])

    total = len(rows)
    # rows are newest-first; attempt_no is chronological (oldest=1)
    attempts = [
        AttemptHistoryItemOut(
            attempt_id=row["attempt_id"],
            attempt_no=total - idx,   # newest row gets highest attempt_no
            started_at=row["started_at"],
            score=row["score"],
            time_taken=row["time_taken"],
            accuracy=row["accuracy"],
            total_questions=row["total_questions"],
        )
        for idx, row in enumerate(rows)
    ]

    return GetAttemptHistoryResponse(test_id=test_id, attempts=attempts)


@router.get("/filters-metadata")
def get_filters_metadata(response: Response):
    """
    Returns unique non-null values for asked_in and source to populate
    the advanced filters dropdowns on the frontend (cached 5 minutes).
    """
    response.headers["Cache-Control"] = "public, max-age=1800"

    def _load():
        with get_db_connection() as conn:
            cursor = conn.cursor()
            try:
                cursor.execute(
                    """
                    SELECT 'asked_in' AS kind, asked_in AS val FROM questions WHERE asked_in IS NOT NULL AND asked_in != ''
                    UNION
                    SELECT 'source' AS kind, source AS val FROM questions WHERE source IS NOT NULL AND source != ''
                    """
                )
                asked_in_list = []
                source_list = []
                for kind, val in cursor.fetchall():
                    if kind == "asked_in":
                        asked_in_list.append(val)
                    else:
                        source_list.append(val)
                asked_in_list.sort()
                source_list.sort()
            finally:
                cursor.close()
        return {"asked_in": asked_in_list, "source": source_list}

    return get_or_set("filters_metadata:all", 1800, _load)