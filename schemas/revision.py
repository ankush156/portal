from pydantic import Field
from schemas import CamelModel, QuestionOut

class GenerateRevisionRequest(CamelModel):
    subject_id: int | None = None
    sub_subject_id: int | None = None
    topic_id: int | None = None
    sub_topic_id: int | None = None
    
    start_date: str
    end_date: str
    
    question_count: int = Field(10, gt=0, le=100)
    focus_mode: str = "mistakes_first"
    exclude_question_ids: list[str] | None = None

class GenerateRevisionQuestionsResponse(CamelModel):
    """Response for POST /api/generate-revision-questions."""
    questions: list[QuestionOut]
