"""
Test attempt routes.

POST /api/attempts
    — submits a completed test attempt, computes stats, and redirects
      the frontend to /analysis/{attempt_id}.

GET /api/attempts/{attempt_id}
    — returns full attempt detail (stats + every per-question answer).
      Used by the analysis page to render metrics, and by the test page
      when entering Analysis Mode to pre-populate the answer arrays.

PATCH /api/attempts/{attempt_id}/answers/{question_id}/watch-out
    — toggles is_watch_out on an already-persisted answer row. Called
      during the post-submit review/analysis screen.
"""

from fastapi import APIRouter, HTTPException

from database.database import get_db_connection
from database.attempts import (
    insert_attempt,
    insert_attempt_answers,
    update_watch_out,
    get_attempt,
    get_all_user_attempts,
    update_question_scores,
)
from schemas.attempts import (
    SubmitAttemptRequest,
    SubmitAttemptResponse,
    WatchOutUpdate,
    GetAttemptResponse,
    AttemptAnswerOut,
    GetUserAttemptsResponse,
    UserAttemptItemOut,
)


router = APIRouter(prefix="/api", tags=["attempts"])


@router.post("/attempts", response_model=SubmitAttemptResponse)
def submit_attempt(payload: SubmitAttemptRequest):
    """
    Persists a test attempt and all per-question answers.
    Stats are computed in database/attempts.py.
    """

    answers = [a.model_dump() for a in payload.answers]

    with get_db_connection() as conn:
        (
            attempt_id,
            score,
            correct_count,
            incorrect_count,
            unanswered_count,
            accuracy,
            completion_rate,
        ) = insert_attempt(
            conn,
            test_id=payload.test_id,
            user_id=1,  # enforced server-side, not taken from client
            started_at=payload.started_at,
            time_taken=payload.time_taken,
            answers=answers,
            total_questions=len(answers),
        )

        insert_attempt_answers(conn, attempt_id=attempt_id, answers=answers)

        # Update each question's global difficulty score based on this attempt
        update_question_scores(conn, answers)
        
        # Commit the updates since update_question_scores relies on the caller to commit
        conn.commit()

    return SubmitAttemptResponse(
        attempt_id=attempt_id,
        score=score,
        correct_count=correct_count,
        incorrect_count=incorrect_count,
        unanswered_count=unanswered_count,
        total_questions=len(answers),
        accuracy=accuracy,
        completion_rate=completion_rate,
        time_taken=payload.time_taken,
    )


@router.get("/attempts/{attempt_id}", response_model=GetAttemptResponse)
def get_attempt_detail(attempt_id: str):
    """
    Returns full attempt detail for the analysis page and the test
    page (when entering Analysis Mode). Returns 404 if not found.
    """

    with get_db_connection() as conn:
        attempt = get_attempt(conn, attempt_id)

    if not attempt:
        raise HTTPException(
            status_code=404,
            detail=f"Attempt {attempt_id} not found.",
        )

    return GetAttemptResponse(
        attempt_id=attempt["attempt_id"],
        test_id=attempt["test_id"],
        user_id=attempt["user_id"],
        started_at=attempt["started_at"],
        time_taken=attempt["time_taken"],
        score=attempt["score"],
        correct_count=attempt["correct_count"],
        incorrect_count=attempt["incorrect_count"],
        unanswered_count=attempt["unanswered_count"],
        total_questions=attempt["total_questions"],
        accuracy=attempt["accuracy"],
        completion_rate=attempt["completion_rate"],
        answers=[
            AttemptAnswerOut(**ans) for ans in attempt["answers"]
        ],
    )


@router.patch("/attempts/{attempt_id}/answers/{question_id}/watch-out")
def patch_watch_out(attempt_id: str, question_id: str, payload: WatchOutUpdate):
    """
    Updates is_watch_out on a single answer row after submission.
    Called during Analysis Mode when the user toggles Watch Out.
    """

    with get_db_connection() as conn:
        updated = update_watch_out(
            conn,
            attempt_id=attempt_id,
            question_id=question_id,
            is_watch_out=payload.is_watch_out,
        )

        conn.commit()

    if not updated:
        raise HTTPException(
            status_code=404,
            detail=f"No answer found for attempt {attempt_id}, question {question_id}.",
        )

    return {"updated": True, "is_watch_out": payload.is_watch_out}


@router.get("/user/attempts", response_model=GetUserAttemptsResponse)
def get_user_attempts(limit: int = 15, offset: int = 0):
    """
    Returns attempts across all tests for the current user (hardcoded to user 1 for now).
    Supports pagination via limit and offset.
    """

    with get_db_connection() as conn:
        rows = get_all_user_attempts(conn, user_id=1, limit=limit, offset=offset)

    attempts = [
        UserAttemptItemOut(**row)
        for row in rows
    ]

    return GetUserAttemptsResponse(attempts=attempts)
