from pydantic import Field
from schemas import CamelModel

class GenerateRevisionRequest(CamelModel):
    subject_id: int | None = None
    sub_subject_id: int | None = None
    topic_id: int | None = None
    sub_topic_id: int | None = None
    
    start_date: str
    end_date: str
    
    question_count: int = Field(10, gt=0, le=100)
    exclude_question_ids: list[str] | None = None
