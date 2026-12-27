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

from auth import get_current_user
from database.database import bulk_execute_values, get_db_connection, is_postgres
from database.companion_mock import claim_device, get_run, finalize_run, public_run
from database.ttl_cache import invalidate_user_dashboard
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

        if is_pyq:
            # Detect section filter if not provided directly
            sec_filter = payload.section
            q_ids = [a["question_id"] for a in answers]
            if not sec_filter and q_ids:
                fmt_str = ','.join(['%s'] * len(q_ids))
                cursor.execute(f"SELECT DISTINCT section_name FROM pyq_questions WHERE question_id IN ({fmt_str})", tuple(q_ids))
                sec_rows = cursor.fetchall()
                if len(sec_rows) == 1 and len(answers) < 100:
                    sec_filter = sec_rows[0]["section_name"]

            # Fetch official answers and marking scheme from pyq_solutions
            solutions_map = {}
            if q_ids:
                format_strings = ','.join(['%s'] * len(q_ids))
                cursor.execute(f"""
                    SELECT question_id, correct_answer, pos_marks, neg_marks 
                    FROM pyq_solutions 
                    WHERE question_id IN ({format_strings})
                """, tuple(q_ids))
                for row in cursor.fetchall():
                    solutions_map[row["question_id"]] = row

            correct_count = 0
            incorrect_count = 0
            unanswered_count = 0
            total_score = 0.0

            for a in answers:
                qid = a["question_id"]
                selected = a.get("selected_answer")
                sol = solutions_map.get(qid)

                pos_mark = float(sol["pos_marks"]) if sol and sol.get("pos_marks") else 2.0
                neg_mark = float(sol["neg_marks"]) if sol and sol.get("neg_marks") else 0.5

                if selected is None or selected == "":
                    a["is_correct"] = False
                    unanswered_count += 1
                elif sol and selected.lower() == str(sol["correct_answer"]).lower():
                    a["is_correct"] = True
                    correct_count += 1
                    total_score += pos_mark
                else:
                    a["is_correct"] = False
                    incorrect_count += 1
                    total_score -= neg_mark

            score = round(total_score, 2)
            total_q = len(answers)
            attempted = correct_count + incorrect_count
            accuracy = round((correct_count / attempted) * 100, 2) if attempted > 0 else 0.0
            completion_rate = round((attempted / total_q) * 100, 2) if total_q > 0 else 0.0

            import uuid
            attempt_id = str(uuid.uuid4())

            # Insert into pyq_test_attempts
            insert_att_sql = """
                INSERT INTO pyq_test_attempts (
                    attempt_id, test_id, user_id, section_filter, time_taken, score,
                    correct_count, incorrect_count, unanswered_count,
                    total_questions, accuracy, completion_rate
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """
            cursor.execute(insert_att_sql, (
                attempt_id, payload.test_id, uid, sec_filter, payload.time_taken, score,
                correct_count, incorrect_count, unanswered_count,
                total_q, accuracy, completion_rate
            ))

            # Bulk insert answers into pyq_test_attempt_answers
            ans_rows = [
                (
                    attempt_id,
                    a["question_id"],
                    a.get("selected_answer"),
                    bool(a.get("is_correct")),
                    bool(a.get("was_marked_review")),
                    a.get("time_spent_seconds", 0),
                )
                for a in answers
            ]
            bulk_execute_values(
                conn,
                cursor,
                pg_sql="""
                    INSERT INTO pyq_test_attempt_answers (
                        attempt_id, question_id, selected_answer, is_correct,
                        was_marked_review, time_spent_seconds
                    ) VALUES %s
                """,
                mysql_sql="""
                    INSERT INTO pyq_test_attempt_answers (
                        attempt_id, question_id, selected_answer, is_correct,
                        was_marked_review, time_spent_seconds
                    ) VALUES (%s, %s, %s, %s, %s, %s)
                """,
                rows=ans_rows,
            )

            conn.commit()
            cursor.close()
            invalidate_user_dashboard(uid)

            return SubmitAttemptResponse(
                attempt_id=attempt_id,
                score=score,
                correct_count=correct_count,
                incorrect_count=incorrect_count,
                unanswered_count=unanswered_count,
                total_questions=total_q,
                accuracy=accuracy,
                completion_rate=completion_rate,
                time_taken=payload.time_taken,
            )

        cursor.close()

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
            # Check pyq_test_attempts
            cursor = conn.cursor(dictionary=True)
            cursor.execute("""
                SELECT 
                    attempt_id, test_id, user_id, section_filter, started_at, time_taken, score,
                    correct_count, incorrect_count, unanswered_count, total_questions,
                    accuracy, completion_rate
                FROM pyq_test_attempts 
                WHERE attempt_id = %s
            """, (attempt_id,))
            pyq_att = cursor.fetchone()
            if pyq_att:
                if pyq_att["user_id"] != current_user["user_id"]:
                    cursor.close()
                    raise HTTPException(status_code=404,detail="Attempt not found.")
                if pyq_att["started_at"]:
                    pyq_att["started_at"] = pyq_att["started_at"].isoformat()

                cursor.execute("""
                    SELECT 
                        question_id, selected_answer, is_correct,
                        was_marked_review, 0 as is_watch_out, time_spent_seconds
                    FROM pyq_test_attempt_answers 
                    WHERE attempt_id = %s
                """, (attempt_id,))
                pyq_att["answers"] = cursor.fetchall()
                cursor.close()

                return GetAttemptResponse(
                    attempt_id=pyq_att["attempt_id"],
                    test_id=pyq_att["test_id"],
                    user_id=pyq_att["user_id"],
                    started_at=pyq_att["started_at"],
                    time_taken=pyq_att["time_taken"],
                    score=pyq_att["score"],
                    correct_count=pyq_att["correct_count"],
                    incorrect_count=pyq_att["incorrect_count"],
                    unanswered_count=pyq_att["unanswered_count"],
                    total_questions=pyq_att["total_questions"],
                    accuracy=pyq_att["accuracy"],
                    completion_rate=pyq_att["completion_rate"],
                    section_name=pyq_att.get("section_filter"),
                    answers=[
                        AttemptAnswerOut(**ans) for ans in pyq_att["answers"]
                    ],
                )
            cursor.close()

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
        rows = get_all_user_attempts(conn, user_id=current_user["user_id"], limit=limit, offset=offset)

    attempts = [
        UserAttemptItemOut(**row)
        for row in rows
    ]

    return GetUserAttemptsResponse(attempts=attempts)
