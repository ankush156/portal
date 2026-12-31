from fastapi import APIRouter, Depends, HTTPException
from auth import get_current_user
from database.database import get_db_connection
from database.ttl_cache import invalidate_user_dashboard
from database.practice import (
    create_practice_session, 
    get_more_practice_questions, 
    save_practice_answers,
    get_practice_sessions_history,
    get_practice_session_details
)
from schemas.practice import (
    GeneratePracticeRequest,
    GeneratePracticeResponse,
    GenerateMorePracticeRequest,
    GenerateMorePracticeResponse,
    SubmitPracticeRequest,
    SubmitPracticeResponse,
    PracticeHistoryResponse,
    PracticeSessionDetailsResponse
)

router = APIRouter(prefix="/api/practice", tags=["practice"])

@router.post("/generate", response_model=GeneratePracticeResponse)
def generate_practice(payload: GeneratePracticeRequest, current_user: dict = Depends(get_current_user)):
    uid = current_user["user_id"]
    with get_db_connection() as conn:
        session_id = create_practice_session(
            conn,
            user_id=uid,
            subject_id=payload.subject_id,
            sub_subject_id=payload.sub_subject_id,
            topic_id=payload.topic_id,
            sub_topic_id=payload.sub_topic_id,
        )
        questions = get_more_practice_questions(conn, session_id, limit=25, user_id=uid)

        conn.commit()

    return GeneratePracticeResponse(
        session_id=session_id,
        questions=questions,
    )

@router.post("/generate-more", response_model=GenerateMorePracticeResponse)
def generate_more_practice(payload: GenerateMorePracticeRequest, current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        questions = get_more_practice_questions(conn, payload.session_id, limit=25, user_id=current_user["user_id"])
        conn.commit()

    return GenerateMorePracticeResponse(
        questions=questions,
        has_more=len(questions) > 0,
    )

@router.post("/submit", response_model=SubmitPracticeResponse)
def submit_practice(payload: SubmitPracticeRequest, current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        cur = conn.cursor()
        try:
            cur.execute("SELECT 1 FROM practice_sessions WHERE session_id=%s AND user_id=%s FOR UPDATE",
                        (payload.session_id, current_user["user_id"]))
            if not cur.fetchone():
                raise HTTPException(404, "Practice session not found.")
            cur.execute("""SELECT link.question_id, q.correct_answer FROM practice_session_questions link
                           JOIN questions q ON q.question_id=link.question_id WHERE link.session_id=%s""",
                        (payload.session_id,))
            expected = {str(qid).strip(): correct for qid, correct in cur.fetchall()}
            received = [answer.question_id for answer in payload.answers]
            if not expected or set(received) != set(expected) or len(received) != len(expected):
                raise HTTPException(409, "Questions do not match this session. Reload before submitting.")
            for answer in payload.answers:
                correct = expected[answer.question_id]
                answer.is_correct = (answer.selected_answer.lower() == correct.strip().lower()
                                     if answer.selected_answer and correct else None)
        finally:
            cur.close()
        save_practice_answers(conn, payload.session_id, payload.answers)

        conn.commit()
    invalidate_user_dashboard(current_user["user_id"])

    return SubmitPracticeResponse(success=True)

@router.get("/sessions", response_model=PracticeHistoryResponse)
def get_practice_sessions(current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        sessions = get_practice_sessions_history(conn, user_id=current_user["user_id"])
        
        # Convert datetime to string
        formatted_sessions = []
        for s in sessions:
            s["started_at"] = str(s["started_at"]) if s.get("started_at") else None
            s["ended_at"] = str(s["ended_at"]) if s.get("ended_at") else None
            formatted_sessions.append(s)

    return PracticeHistoryResponse(sessions=formatted_sessions)

@router.get("/session/{session_id}", response_model=PracticeSessionDetailsResponse)
def get_practice_session(session_id: str, current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        questions = get_practice_session_details(conn, session_id, user_id=current_user["user_id"])

    if questions is None:
        raise HTTPException(status_code=404, detail=f"Practice session '{session_id}' not found.")

    return PracticeSessionDetailsResponse(
        session_id=session_id,
        questions=questions,
    )
