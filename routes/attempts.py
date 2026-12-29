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

from fastapi import APIRouter, Header, Depends, HTTPException

from fastapi.responses import JSONResponse
from database import pyq_sessions
from auth import get_current_user
from database.database import bulk_execute_values, get_db_connection, is_postgres
from database.companion_mock import claim_device, get_run, finalize_run, public_run
from database.ttl_cache import invalidate_user_dashboard
from database.choice_options import KEYS, choices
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
def submit_attempt(payload: SubmitAttemptRequest, current_user: dict = Depends(get_current_user), x_mock_device: str = Header(default="")):
    """
    Persists a test attempt and all per-question answers.
    Automatically detects PYQ tests and grades against pyq_solutions.
    """
    uid = current_user["user_id"]

    answers = [a.model_dump() for a in payload.answers]

    with get_db_connection() as conn:
        if payload.test_id.startswith("pyq-"):
            result = pyq_sessions.finish(conn,uid,payload.test_id,x_mock_device,answers,payload.auto_expired)
            conn.commit()
            invalidate_user_dashboard(uid)
            if result.get("practice"):
                return JSONResponse(result)
            return SubmitAttemptResponse(**result)
        if is_postgres(conn):
            run = get_run(conn,uid,test_id=payload.test_id,lock=True)
            if run:
                claim_device(conn,run,x_mock_device)
                result = finalize_run(conn,run,answers)
                conn.commit()
                invalidate_user_dashboard(uid)
                return SubmitAttemptResponse(**result)
        cursor = conn.cursor(dictionary=True)
        cursor.execute("SELECT test_id FROM pyq_tests WHERE test_id = %s", (payload.test_id,))
        is_pyq = cursor.fetchone() is not None

        if not is_pyq:
            if is_postgres(conn):
                from database.mock_access import guard_test
                guard_test(conn,payload.test_id,uid,"submit")
            cursor.execute("""
                SELECT q.question_id, q.correct_answer, q.options_json
                FROM test_questions tq JOIN questions q ON tq.question_id=q.question_id
                WHERE tq.test_id=%s
            """, (payload.test_id,))
            keys = {str(q["question_id"]): q for q in cursor.fetchall()}
            for answer in answers:
                question = keys.get(str(answer["question_id"]))
                selected = answer["selected_answer"]
                if selected is not None:
                    selected = selected.strip().lower()
                    answer["selected_answer"] = selected
                if selected == "e" and (not question or not any(
                    opt.get("id") == "e" for opt in choices(question)
                )):
                    raise HTTPException(400, "Option E is unavailable for this question.")
                if question and question["correct_answer"] in KEYS:
                    answer["is_correct"] = selected == question["correct_answer"]
        cursor.close()
        if is_pyq:
            raise HTTPException(409,"Start this paper from Previous Year Papers.")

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
            user_id=uid,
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
        invalidate_user_dashboard(uid)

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
def get_attempt_detail(attempt_id: str, current_user: dict = Depends(get_current_user)):
    """
    Returns full attempt detail for the analysis page and the test
    page (when entering Analysis Mode). Supports both standard and PYQ attempts.
    """

    with get_db_connection() as conn:
        if attempt_id.startswith("pyq-"):
            return GetAttemptResponse(**pyq_sessions.detail(conn,current_user["user_id"],attempt_id))
        attempt = get_attempt(conn, attempt_id)
        companion = None
        if attempt:
            if attempt["user_id"] != current_user["user_id"]:
                raise HTTPException(status_code=404,detail="Attempt not found.")
            if is_postgres(conn):
                run = get_run(conn,current_user["user_id"],test_id=attempt["test_id"])
                if run:
                    companion = public_run(run)
                    if run["run_status"] == "submitted" and run["attempt_id"] == attempt_id:
                        from database.companion_mock import comparison
                        companion.update(comparison(conn, run))

    if not attempt:
        raise HTTPException(
            status_code=404,
            detail=f"Attempt {attempt_id} not found.",
        )

    return GetAttemptResponse(
        companion=companion,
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
def patch_watch_out(attempt_id: str, question_id: str, payload: WatchOutUpdate, current_user: dict = Depends(get_current_user)):
    """
    Updates is_watch_out on a single answer row after submission.
    Called during Analysis Mode when the user toggles Watch Out.
    """

    with get_db_connection() as conn:
        if attempt_id.startswith("pyq-"):
            r = pyq_sessions.owned(conn,current_user["user_id"],attempt_id,True)
            for a in r["answers"] or []:
                if a["question_id"]==question_id:
                    import json
                    a["is_watch_out"]=payload.is_watch_out
                    pyq_sessions._write(conn,"UPDATE pyq_sessions SET answers=%s WHERE id=%s",(json.dumps(r["answers"]),attempt_id))
                    conn.commit()
                    return {"ok":True}
            raise HTTPException(404,"Answer not found.")
        existing = get_attempt(conn,attempt_id)
        if not existing or existing["user_id"] != current_user["user_id"]:
            raise HTTPException(status_code=404,detail="Attempt not found.")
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
def get_user_attempts(limit: int = 15, offset: int = 0, current_user: dict = Depends(get_current_user)):
    """
    Returns attempts across all tests for the currently logged-in user.
    Supports pagination via limit and offset.
    """

    with get_db_connection() as conn:
        uid = current_user["user_id"]
        if offset < 0 or limit < 1:
            raise HTTPException(400,"Invalid pagination")
        rows = get_all_user_attempts(conn,user_id=uid,limit=limit+offset,offset=0)
        if is_postgres(conn):
            rows += pyq_sessions.recent(conn,uid,limit+offset)
        rows.sort(key=lambda row:(row["started_at"],row["attempt_id"]),reverse=True)
        rows = rows[offset:offset+limit]

    attempts = [
        UserAttemptItemOut(**row)
        for row in rows
    ]

    return GetUserAttemptsResponse(attempts=attempts)
