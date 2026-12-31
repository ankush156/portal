from pydantic import BaseModel, Json, Field
from typing import Optional, Literal
from datetime import datetime

class SubmitReportRequest(BaseModel):
    question_id: str = Field(min_length=1, max_length=100)
    reason: str = Field(min_length=1, max_length=255)
    comments: Optional[str] = Field(default="", max_length=5000)

class ReportResponse(BaseModel):
    report_id: str
    question_id: str
    reason: str
    comments: Optional[str]
    status: str
    created_at: datetime
    solved_at: Optional[datetime]
    
    # Joined question details
    question: Optional[str] = ""
    option_a: Optional[str] = ""
    option_b: Optional[str] = ""
    option_c: Optional[str] = ""
    option_d: Optional[str] = ""
    correct_answer: Optional[str] = ""
    explanation: Optional[str] = None
    question_type: Optional[str] = "standard"
    content_json: Json[dict | list] | dict | list | None = None
    options_json: Json[list] | list | None = None
    explanation_json: Json[list] | list | None = None
