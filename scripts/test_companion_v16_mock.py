"""Run only against an empty disposable PostgreSQL database."""
import os, sys, json
from datetime import datetime, timedelta, timezone
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import psycopg2
from fastapi import HTTPException
from database.database import PgConnectionWrapper
from database.models import _create_tables_postgres
from database import companion as cp, companion_mock as cm
from schemas.tests import GetTestResponse
from schemas.attempts import SubmitAttemptResponse

def must_fail(fn,status):
    try:
        fn()
    except HTTPException as exc:
        assert exc.status_code==status, exc
    else:
        raise AssertionError("Expected denial")

def run(raw,require_disposable_name=True):
    conn=PgConnectionWrapper(raw);c=conn.cursor()
    c.execute("SELECT current_database()")
    if require_disposable_name: assert c.fetchone()[0].startswith("companion_test")
    c.execute("SELECT count(*) FROM information_schema.tables WHERE table_schema='public'");assert c.fetchone()[0]==0
    _create_tables_postgres(c);raw.commit()

    collections = (Path(__file__).resolve().parents[1]/"database/mock_collections.sql").read_text()
    # Plain PostgreSQL fixtures do not have Supabase client roles.
    c.execute("\n".join(line for line in collections.splitlines() if not line.startswith("REVOKE ALL ON ")))
    for migration in sorted((Path(__file__).resolve().parents[1]/"database/migrations").glob("[0-9][0-9][0-9]_*.sql")):
        c.execute(migration.read_text())
    raw.commit()
    c.execute("INSERT INTO users(user_id,username,name) VALUES (101,'qa1','QA1'),(102,'qa2','QA2'),(103,'qa3','QA3')")
    c.execute("INSERT INTO subjects(subject_id,name) VALUES(1,'Math')")
    c.execute("INSERT INTO sub_subjects(sub_subject_id,subject_id,name) VALUES(1,1,'Math')")
    c.execute("INSERT INTO topics(topic_id,sub_subject_id,name) VALUES(1,1,'Math')")
    c.execute("INSERT INTO sub_topics(sub_topic_id,topic_id,name) VALUES(1,1,'Math')")
    qids=[f"00000000-0000-0000-0000-{i:012}" for i in range(1,5)]
    for i,qid in enumerate(qids):
        c.execute("""INSERT INTO questions(question_id,subject_id,sub_subject_id,topic_id,sub_topic_id,
          question,question_hash,option_a,option_b,option_c,option_d,correct_answer,explanation)
          VALUES(%s,1,1,1,1,%s,%s,'One','Two','Three','Four','a','Secret explanation')""",(qid,f"Question {i}",str(i)*64))
    mid="00000000-0000-0000-0001-000000000001";private="00000000-0000-0000-0001-000000000002"
    c.execute("INSERT INTO mock_tests(mock_test_id,user_id,mock_name,category,subject_id,total_questions) VALUES(%s,101,'Paper','Batch',1,2),(%s,102,'Private','Batch',1,1)",(mid,private))
    for i,qid in enumerate(qids[:2]):
        c.execute("INSERT INTO mock_test_questions VALUES(%s,%s,%s)",(mid,qid,i+1))
    c.execute("INSERT INTO mock_test_questions VALUES(%s,%s,1)",(private,qids[3]))
    plan=cp.create_study_plan(conn,101,"QA",timezone="UTC")
    cp.upsert_plan_member(conn,plan["plan_id"],102,"editor")
    cp.upsert_plan_member(conn,plan["plan_id"],103,"viewer")
    raw.commit()
    from database.question_bank import get_random_questions
    assert get_random_questions(conn,user_id=101,allow_all=True,count_only=True)==4
    assert len(cm.compose(conn,101,{"block_id":None,"question_config":{"batches":[{"kind":"4tier","count":2,"label":"All"}]}}))==2
    try:get_random_questions(conn,user_id=101);raise AssertionError('Legacy no-filter request should be rejected')
    except ValueError:pass
    must_fail(lambda:cm.authorize_config(conn,101,private,{}),403)
    cfg=cm.authorize_config(conn,101,None,{"batches":[{"kind":"existing","mock_test_id":mid,"count":2},{"kind":"4tier","subject_id":1,"count":2}],
        "positive":3,"negative":1,"group":True,"options":True,"timing_mode":"total","total_minutes":2})
    assert cfg["batches"][0]["source_owner_id"]==101
    block=cp.create_study_block(conn,plan["plan_id"],101,"QA block","2026-12-26",900,1020,"green",[
        {"mode":"study","title":"Study","start_minute":900,"end_minute":960},
        {"mode":"mock","title":"Exam","start_minute":960,"end_minute":1020,"question_config":cfg}])
    sid=cp.get_block_segment_ids(conn,block)[1];raw.commit()
    before=datetime(2026,12,26,14,59,tzinfo=timezone.utc); start=before+timedelta(minutes=1)
    must_fail(lambda:cm.start_run(conn,101,sid,now=before),403);raw.rollback()
    must_fail(lambda:cm.start_run(conn,999,sid,now=start),403);raw.rollback()
    viewer=cm.start_run(conn,103,sid,now=start);raw.commit()
    viewer_id=viewer["test_id"]
    assert cm.start_run(conn,103,sid,now=start)["test_id"]==viewer_id
    must_fail(lambda:cm.fetch_run_test(conn,101,viewer_id,now=start),404);raw.rollback()
    result=cm.start_run(conn,101,sid,now=start);raw.commit()
    test_id=result["test_id"]; rid=result["companion"]["runId"]
    assert cm.start_run(conn,101,sid,now=start)["test_id"]==test_id
    run=cm.get_run(conn,101,test_id=test_id)
    paper=run["paper_snapshot"]
    assert len(paper)==4 and len(set(q["question_id"] for q in paper))==4
    assert run["duration_seconds"]==120
    hidden=GetTestResponse(**cm.fetch_run_test(conn,101,test_id,now=start))
    assert all(q.correct_answer=="" and q.explanation is None for q in hidden.questions)
    must_fail(lambda:cm.fetch_run_test(conn,102,test_id,now=start),404);raw.rollback()
    # Each member gets a private run of the same immutable paper.
    other=cm.start_run(conn,102,sid,now=start);raw.commit()
    assert other["test_id"]!=test_id
    assert cm.get_run(conn,102,test_id=other["test_id"])["paper_snapshot"]==paper
    assert cm.get_run(conn,103,test_id=viewer_id)["paper_snapshot"]==paper
    device1,device2=str(cm.uuid.uuid4()),str(cm.uuid.uuid4())
    cm.claim_device(conn,run,device1);raw.commit()
    must_fail(lambda: cm.claim_device(conn,run,device2),409);raw.rollback()
    cm.claim_device(conn,run,device1,release=True)
    cm.claim_device(conn,run,device2);raw.commit()
    answer=[{"question_id":paper[0]["question_id"],"selected_answer":paper[0]["correct_answer"],"is_correct":False,
             "time_spent_seconds":10,"was_marked_review":False,"is_watch_out":False},
            {"question_id":paper[1]["question_id"],"selected_answer":next(k for k in "abcd" if k!=paper[1]["correct_answer"]),
             "is_correct":True,"time_spent_seconds":5,"was_marked_review":True,"is_watch_out":False}]
    saved=cm.save_draft(conn,101,rid,answer,1,now=start+timedelta(seconds=20));raw.commit()
    assert saved["currentIndex"]==1 and len(saved["answersDraft"])==2
    must_fail(lambda:cm.save_draft(conn,101,rid,[{"question_id":"alien","selected_answer":"a"}],0,now=start+timedelta(seconds=30)),400);raw.rollback()
    assert viewer_id not in (test_id,other["test_id"])
    viewer_run=cm.get_run(conn,103,test_id=viewer_id,lock=True)
    viewer_answers=[{"question_id":q["question_id"],"selected_answer":q["correct_answer"],
                     "time_spent_seconds":5,"was_marked_review":False,"is_watch_out":False}
                    for q in viewer_run["paper_snapshot"]]
    viewer_result=cm.finalize_run(conn,viewer_run,viewer_answers,now=start+timedelta(seconds=30));raw.commit()
    assert viewer_result["correct_count"]==4
    assert "members" not in cm.comparison(conn,cm.get_run(conn,103,test_id=viewer_id))
    assert cm.get_run(conn,101,test_id=test_id)["run_status"]=="in_progress"
    # Bank edits must not affect existing paper or scoring.
    c.execute("UPDATE questions SET correct_answer='d',question='Changed' WHERE question_id=%s",(paper[0]["question_id"],));raw.commit()
    run=cm.get_run(conn,101,test_id=test_id,lock=True)
    att=cm.finalize_run(conn,run,answer,now=start+timedelta(seconds=40));raw.commit()
    assert float(att["score"])==2 and att["correct_count"]==1 and att["incorrect_count"]==1 and att["unanswered_count"]==2
    def member_summary(uid):
        blocks=cp.get_plan_blocks(conn,plan["plan_id"],"2026-12-26","2026-12-26",uid)
        return cp.calendar_summary(blocks,now=start+timedelta(seconds=41))
    assert float(member_summary(101)["scores"][0]["score"])==2
    assert float(member_summary(103)["scores"][0]["score"])==float(viewer_result["score"])!=2
    assert not member_summary(102)["scores"]
    assert SubmitAttemptResponse(**att).time_taken==40
    from database.attempts import get_all_user_attempts
    from schemas.attempts import UserAttemptItemOut
    assert UserAttemptItemOut(**get_all_user_attempts(conn,101)[0]).companion_attempt_no==1
    group=cm.comparison(conn,cm.get_run(conn,101,test_id=test_id))["members"]
    assert len(group)==2 and group[0]["mine"] and not group[1]["mine"]
    assert None in group[0]["answers"].values()
    assert all(group[1]["answers"][q["question_id"]]==q["correct_answer"] for q in paper if q["question_id"] in group[1]["answers"])
    assert cm.fetch_run_test(conn,101,test_id,now=start+timedelta(seconds=41))["questions"][0]["question"]!="Changed"
    assert cm.finalize_run(conn,cm.get_run(conn,101,test_id=test_id,lock=True))["attempt_id"]==att["attempt_id"]
    assert cm.start_run(conn,101,sid,now=start+timedelta(hours=3))["test_id"]==test_id
    again=cm.start_run(conn,101,sid,reattempt=True,now=start+timedelta(hours=3));raw.commit()
    assert again["test_id"]!=test_id and cm.get_run(conn,101,test_id=again["test_id"])["paper_snapshot"]==paper
    # Expiry uses persisted draft only and is idempotent.
    ar=cm.get_run(conn,101,test_id=again["test_id"])
    at=start+timedelta(hours=3)
    cm.save_draft(conn,101,ar["run_id"],answer,1,now=at+timedelta(seconds=30));raw.commit()
    expired=cm.fetch_run_test(conn,101,again["test_id"],now=at+timedelta(seconds=121));raw.commit()
    assert expired["companion"]["status"]=="submitted"
    assert cm.get_attempt(conn,expired["companion"]["attemptId"])["correct_count"]==1
    assert cp.get_plan_blocks(conn,plan["plan_id"],"2026-12-26","2026-12-26",101)[0]["segments"][1]["track"]["state_code"]=="completed"
    prior=cm.get_run(conn,101,test_id=test_id)
    changed={**cfg,"timing_mode":"total","total_minutes":5,"positive":7}
    c.execute("UPDATE study_block_segments SET question_config=%s WHERE segment_id=%s",(json.dumps(changed),sid))
    updated=cm.start_run(conn,101,sid,reattempt=True,now=at+timedelta(hours=1))
    assert updated["companion"]["positive"]==7 and updated["companion"]["durationSeconds"]==300
    assert cm.get_run(conn,101,test_id=test_id)["paper_snapshot"]==prior["paper_snapshot"]
    assert "members" not in cm.comparison(conn,prior)
    raw.rollback()
    print("PASS shared paper, device exclusion, lease release, updated rules, immutable submitted history")
    cp.delete_study_block(conn,block)
    assert any(a["attempt_id"]==att["attempt_id"] for a in get_all_user_attempts(conn,101))
    assert cm.fetch_run_test(conn,101,test_id)["questions"]==paper
    raw.rollback()
    print("PASS deleted schedule retains submitted history and solutions")
    # Bulk imports reuse existing hierarchy and ID; never retain raw answers in plan config.
    from database.companion_bulk import import_bulk,parse_bulk
    payload={"subject":"Math","sub_subject":"Math","topic":"Math","sub_topic":"Math","question_type":"standard",
        "content_json":{"text":"Synthetic QA bulk test only"},"options_json":[{"id":k,"text":str(i+1)} for i,k in enumerate("abcd")],
        "correct_answer":"a","explanation_json":[{"type":"text","content":"Synthetic fixture explanation"}],"asked_in":"QA","source":"QA"}
    raw_json=json.dumps(payload)
    cfg_bulk=cm.authorize_config(conn,101,None,{"batches":[{"id":"bulk1","kind":"bulk","label":"Bulk","raw_text":raw_json,"count":1}]})
    raw.commit()
    assert "raw_text" not in cfg_bulk["batches"][0] and len(cfg_bulk["batches"][0]["question_ids"])==1
    assert import_bulk(conn,raw_json)==cfg_bulk["batches"][0]["question_ids"]
    raw.commit()
    assert cm.authorize_config(conn,101,None,cfg_bulk,{"question_config":cfg_bulk})==cfg_bulk
    must_fail(lambda:cm.authorize_config(conn,101,None,cfg_bulk),400);raw.rollback()
    must_fail(lambda:import_bulk(conn,json.dumps({**payload,"correct_answer":"b"})),409);raw.rollback()
    must_fail(lambda:parse_bulk('bad JSON'),400)
    bulk_segment={**cp.get_segment_with_plan(conn,sid),"question_config":cfg_bulk}
    assert cm.compose(conn,101,bulk_segment)==[(cfg_bulk["batches"][0]["question_ids"][0],"Bulk")]
    print("PASS: approved JSON validated, hierarchy reused, duplicate ID retained, conflicting keys rejected, saved batch IDs authorized, no answer keys in configuration.")
    print("PASS: parent-start boundary, shared source authorization, viewer isolation, exact deduped paper, private per-user runs, draft, immutable shuffled paper, authoritative marks, expiry, idempotent submit and reattempt after block end.")

if __name__=="__main__":
    if not os.getenv("COMPANION_TEST_DSN"):raise SystemExit("Set COMPANION_TEST_DSN to fresh companion_test database")
    with psycopg2.connect(os.environ["COMPANION_TEST_DSN"]) as raw:run(raw)
