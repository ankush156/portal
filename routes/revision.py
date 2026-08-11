from fastapi import APIRouter
from database.database import get_db_connection
from database.revision import get_revision_questions
from database.tests import create_test, insert_test_questions
from schemas.revision import GenerateRevisionRequest
from schemas.tests import GenerateTestResponse
from schemas.practice import GenerateMorePracticeResponse

router = APIRouter(prefix="/api", tags=["revision"])

@router.post("/generate-revision-test", response_model=GenerateTestResponse)
def generate_revision_test(payload: GenerateRevisionRequest):
    with get_db_connection() as conn:
        questions = get_revision_questions(
            conn,
            user_id=1,
            start_date=payload.start_date,
            end_date=payload.end_date,
            subject_id=payload.subject_id,
            sub_subject_id=payload.sub_subject_id,
            topic_id=payload.topic_id,
            sub_topic_id=payload.sub_topic_id,
            limit=payload.question_count,
            exclude_question_ids=payload.exclude_question_ids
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

@router.post("/generate-revision-questions", response_model=GenerateMorePracticeResponse)
def generate_revision_questions_endpoint(payload: GenerateRevisionRequest):
    with get_db_connection() as conn:
        questions = get_revision_questions(
            conn,
            user_id=1,
            start_date=payload.start_date,
            end_date=payload.end_date,
            subject_id=payload.subject_id,
            sub_subject_id=payload.sub_subject_id,
            topic_id=payload.topic_id,
            sub_topic_id=payload.sub_topic_id,
            limit=payload.question_count,
            exclude_question_ids=payload.exclude_question_ids
        )
    return GenerateMorePracticeResponse(questions=questions)
