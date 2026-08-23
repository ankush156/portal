from schemas import CamelModel
from schemas.tests import QuestionOut

class GeneratePracticeRequest(CamelModel):
    subject_id: int
    sub_subject_id: int | None = None
    topic_id: int | None = None
    sub_topic_id: int | None = None

class GeneratePracticeResponse(CamelModel):
    session_id: str
    questions: list[QuestionOut]

class GenerateMorePracticeRequest(CamelModel):
    session_id: str

class GenerateMorePracticeResponse(CamelModel):
    questions: list[QuestionOut]
    has_more: bool = True  # False when the question pool is exhausted

class PracticeAnswerItem(CamelModel):
    question_id: str
    selected_answer: str | None
    # None = question was left unanswered; False = answered incorrectly.
    # Keeping this Optional prevents unanswered questions from being
    # counted as incorrect in practice history.
    is_correct: bool | None = None
    time_spent_seconds: int

class SubmitPracticeRequest(CamelModel):
    session_id: str
    answers: list[PracticeAnswerItem]

class SubmitPracticeResponse(CamelModel):
    success: bool

class PracticeSessionSummary(CamelModel):
    session_id: str
    started_at: str
    ended_at: str | None = None
    subject_name: str | None = None
    total_questions: int
    correct_count: int | None = None
    incorrect_count: int | None = None
    total_time_seconds: int | None = None

class PracticeHistoryResponse(CamelModel):
    sessions: list[PracticeSessionSummary]

class PracticeQuestionDetails(QuestionOut):
    selected_answer: str | None = None
    is_correct: bool | None = None
    time_spent_seconds: int | None = None

class PracticeSessionDetailsResponse(CamelModel):
    session_id: str
    questions: list[PracticeQuestionDetails]
