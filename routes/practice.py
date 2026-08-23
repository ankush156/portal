from fastapi import APIRouter, HTTPException
from database.database import get_db_connection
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
def generate_practice(payload: GeneratePracticeRequest):
    with get_db_connection() as conn:
        session_id = create_practice_session(
            conn,
            user_id=1,
            subject_id=payload.subject_id,
            sub_subject_id=payload.sub_subject_id,
            topic_id=payload.topic_id,
            sub_topic_id=payload.sub_topic_id,
        )
        questions = get_more_practice_questions(conn, session_id, limit=25)

        conn.commit()

    return GeneratePracticeResponse(
        session_id=session_id,
        questions=questions,
    )

@router.post("/generate-more", response_model=GenerateMorePracticeResponse)
def generate_more_practice(payload: GenerateMorePracticeRequest):
    with get_db_connection() as conn:
        questions = get_more_practice_questions(conn, payload.session_id, limit=25)
        conn.commit()

    return GenerateMorePracticeResponse(
        questions=questions,
        has_more=len(questions) > 0,
    )

@router.post("/submit", response_model=SubmitPracticeResponse)
def submit_practice(payload: SubmitPracticeRequest):
    with get_db_connection() as conn:
        save_practice_answers(conn, payload.session_id, payload.answers)

        conn.commit()

    return SubmitPracticeResponse(success=True)

@router.get("/sessions", response_model=PracticeHistoryResponse)
def get_practice_sessions():
    with get_db_connection() as conn:
        sessions = get_practice_sessions_history(conn, user_id=1)
        
        # Convert datetime to string
        formatted_sessions = []
        for s in sessions:
            s["started_at"] = str(s["started_at"]) if s.get("started_at") else None
            s["ended_at"] = str(s["ended_at"]) if s.get("ended_at") else None
            formatted_sessions.append(s)

    return PracticeHistoryResponse(sessions=formatted_sessions)

@router.get("/session/{session_id}", response_model=PracticeSessionDetailsResponse)
def get_practice_session(session_id: str):
    with get_db_connection() as conn:
        questions = get_practice_session_details(conn, session_id)

    if questions is None:
        raise HTTPException(status_code=404, detail=f"Practice session '{session_id}' not found.")

    return PracticeSessionDetailsResponse(
        session_id=session_id,
        questions=questions,
    )
