"""Run only in an empty disposable PostgreSQL database."""
import os
import sys
from contextlib import nullcontext
from pathlib import Path
from unittest.mock import patch

import psycopg2
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from database.database import PgConnectionWrapper
from database.models import _create_tables_postgres
from routes import mock_tests as api


def run_import(raw):
    c = raw.cursor()
    c.execute("SELECT current_database()")
    assert c.fetchone()[0].startswith("companion_test")
    c.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")
    assert c.fetchone()[0] == 0
    _create_tables_postgres(c)
    c.execute("INSERT INTO users(user_id,username,name) VALUES(101,'qa1','QA1')")
    raw.commit()
    q = dict(sub_subject="Polity", topic="History", sub_topic="Company Rule",
             content_json={"text":"Sample question"}, correct_answer="a",
             options_json=[{"id":k,"text":k.upper()} for k in "abcd"])
    data = dict(subject="Series", category="Mock", mock_name="QA",
                questions=[dict(q,subject=" GS "),dict(q,subject="Math"),q,dict(q,subject="GS"),dict(q,subject="General Awareness")])
    with patch.object(api,"get_db_connection",lambda:nullcontext(PgConnectionWrapper(raw))):
        for _ in range(2):
            result = api.ingest_mock_test(api.IngestMockTestRequest(json_data=data),{"user_id":101})
            assert result["total_questions"] == 3
    c.execute("""SELECT s.name, m.name, count(DISTINCT q.question_id),count(*)
                 FROM questions q JOIN subjects s ON q.subject_id=s.subject_id
                 JOIN sub_subjects ss ON ss.subject_id=s.subject_id AND ss.sub_subject_id=q.sub_subject_id
                 JOIN topics t ON t.sub_subject_id=ss.sub_subject_id AND t.topic_id=q.topic_id
                 JOIN sub_topics st ON st.topic_id=t.topic_id AND st.sub_topic_id=q.sub_topic_id
                 JOIN mock_test_questions l ON l.question_id=q.question_id
                 JOIN mock_tests mt ON mt.mock_test_id=l.mock_test_id
                 JOIN subjects m ON m.subject_id=mt.subject_id GROUP BY 1,2""")
    assert set(c.fetchall()) == {(key,"Series",1,2) for key in ("General Awareness","Math","Series")}
    from database.hierarchy import get_all_subjects
    data.update(subject="Parmar SSC 5.0",questions=[dict(q,subject="gs"),dict(q,subject="Englsih")])
    with patch.object(api,"get_db_connection",lambda:nullcontext(PgConnectionWrapper(raw))):
        result = api.ingest_mock_test(api.IngestMockTestRequest(json_data=data),{"user_id":101})
        assert result["total_questions"] == 2
    assert {s["name"] for s in get_all_subjects(PgConnectionWrapper(raw))} == {"English","Math","General Awareness","Series"}
    c.execute("SELECT name FROM subjects JOIN mock_tests USING(subject_id) WHERE mock_test_id=%s",(result["mock_test_id"],))
    assert c.fetchone()[0]=="Parmar SSC 5.0"
    print("PASS mixed subjects, nested hierarchy, legacy fallback, duplicate reuse, series preserved")


if __name__ == "__main__":
    with psycopg2.connect(os.environ["COMPANION_TEST_DSN"]) as raw:
        run_import(raw)
