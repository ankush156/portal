from pydantic import BaseModel, Json
from typing import Optional, Literal
from datetime import datetime

class SubmitReportRequest(BaseModel):
    question_id: str
    reason: str
    comments: Optional[str] = ""

class ReportResponse(BaseModel):
    report_id: str
    question_id: str
    reason: str
    comments: Optional[str]
    status: str
    created_at: datetime
    solved_at: Optional[datetime]
    
    # Joined question details
    question: str
    option_a: str
    option_b: str
    option_c: str
    option_d: str
    correct_answer: str
    explanation: Optional[str]
    question_type: str = "standard"
    content_json: Json[dict | list] | dict | list | None = None
    options_json: Json[list] | list | None = None
    explanation_json: Json[list] | list | None = None
