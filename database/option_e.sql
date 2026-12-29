-- Run within a transaction. Existing values already meet the widened checks.
SET LOCAL lock_timeout='4s';
ALTER TABLE public.questions
  DROP CONSTRAINT questions_correct_answer_check,
  ADD CONSTRAINT questions_correct_answer_check CHECK (correct_answer IN ('a','b','c','d','e'));
ALTER TABLE public.test_attempt_answers
  DROP CONSTRAINT test_attempt_answers_selected_answer_check,
  ADD CONSTRAINT test_attempt_answers_selected_answer_check CHECK (selected_answer IN ('a','b','c','d','e'));
ALTER TABLE public.pyq_solutions
  DROP CONSTRAINT pyq_solutions_correct_answer_check,
  ADD CONSTRAINT pyq_solutions_correct_answer_check CHECK (correct_answer IN ('a','b','c','d','e'));
ALTER TABLE public.pyq_test_attempt_answers
  DROP CONSTRAINT pyq_test_attempt_answers_selected_answer_check,
  ADD CONSTRAINT pyq_test_attempt_answers_selected_answer_check CHECK (selected_answer IN ('a','b','c','d','e'));
