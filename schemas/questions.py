from .__init__ import CamelModel

class UpdateQuestionNoteRequest(CamelModel):
    user_added_explanation: str | None = None

class UpdateQuestionRatingRequest(CamelModel):
    user_given_rating: int

class EditQuestionRequest(CamelModel):
    question: str
    option_a: str
    option_b: str
    option_c: str
    option_d: str
    correct_answer: str
    explanation: str | None = None
