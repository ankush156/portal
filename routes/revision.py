from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from auth import get_current_user
from database.database import get_db_connection
from database.revision import get_revision_questions, get_revision_summary
from database.tests import create_test, insert_test_questions
from schemas.revision import GenerateRevisionRequest, GenerateRevisionQuestionsResponse
from schemas.tests import GenerateTestResponse

router = APIRouter(prefix="/api", tags=["revision"])

@router.post("/generate-revision-test", response_model=GenerateTestResponse)
def generate_revision_test(payload: GenerateRevisionRequest, current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        questions = get_revision_questions(
            conn,
            user_id=current_user["user_id"],
            start_date=payload.start_date,
            end_date=payload.end_date,
            subject_id=payload.subject_id,
            sub_subject_id=payload.sub_subject_id,
            topic_id=payload.topic_id,
            sub_topic_id=payload.sub_topic_id,
            limit=payload.question_count,
            exclude_question_ids=payload.exclude_question_ids,
            focus_mode=payload.focus_mode,
        )

        if not questions:
            raise HTTPException(
                status_code=404,
                detail="No attempted questions found for the selected date range and filters."
            )

        test_id = create_test(
            conn,
            subject_id=payload.subject_id,
            sub_subject_id=payload.sub_subject_id,
            topic_id=payload.topic_id,
            sub_topic_id=payload.sub_topic_id,
            question_count=len(questions),
        )

        if questions:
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

@router.post("/generate-revision-questions", response_model=GenerateRevisionQuestionsResponse)
def generate_revision_questions_endpoint(payload: GenerateRevisionRequest, current_user: dict = Depends(get_current_user)):
    with get_db_connection() as conn:
        questions = get_revision_questions(
            conn,
            user_id=current_user["user_id"],
            start_date=payload.start_date,
            end_date=payload.end_date,
            subject_id=payload.subject_id,
            sub_subject_id=payload.sub_subject_id,
            topic_id=payload.topic_id,
            sub_topic_id=payload.sub_topic_id,
            limit=payload.question_count,
            exclude_question_ids=payload.exclude_question_ids,
            focus_mode=payload.focus_mode,
        )
    return GenerateRevisionQuestionsResponse(questions=questions)


@router.get("/revision/summary")
def revision_summary(
    start_date: str = Query(...),
    end_date: str = Query(...),
    subject_id: Optional[int] = Query(default=None),
    sub_subject_id: Optional[int] = Query(default=None),
    topic_id: Optional[int] = Query(default=None),
    sub_topic_id: Optional[int] = Query(default=None),
    focus_mode: str = Query(default="mistakes_first"),
    current_user: dict = Depends(get_current_user),
):
    with get_db_connection() as conn:
        return get_revision_summary(
            conn,
            user_id=current_user["user_id"],
            start_date=start_date,
            end_date=end_date,
            subject_id=subject_id,
            sub_subject_id=sub_subject_id,
            topic_id=topic_id,
            sub_topic_id=sub_topic_id,
            focus_mode=focus_mode,
        )
