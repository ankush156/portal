from .__init__ import CamelModel

class UpdateQuestionNoteRequest(CamelModel):
    user_added_explanation: str | None = None

class UpdateQuestionRatingRequest(CamelModel):
    user_given_rating: int
