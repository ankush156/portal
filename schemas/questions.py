from .__init__ import CamelModel

class UpdateQuestionNoteRequest(CamelModel):
    user_added_explanation: str | None = None

class UpdateQuestionRatingRequest(CamelModel):
    user_given_rating: int

class EditQuestionRequest(CamelModel):
    # Legacy flat fields (optional now)
    question: str | None = None
    option_a: str | None = None
    option_b: str | None = None
    option_c: str | None = None
    option_d: str | None = None
    correct_answer: str
    explanation: str | None = None

    # Structured JSON fields
    question_type: str | None = "standard"
    content_json: dict | list | None = None
    options_json: list | None = None
    explanation_json: list | None = None
