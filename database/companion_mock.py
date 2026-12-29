"""Scheduled mocks use existing test/attempt tables and a private immutable run snapshot."""
from datetime import datetime, timedelta, timezone
import json
import hashlib
import math
import random
import uuid

from fastapi import HTTPException

from database.companion import get_segment_with_plan, get_plan_membership, plan_time, _aware
from database.question_bank import get_random_questions
from database.tests import create_test, insert_test_questions, get_test_questions
from database.attempts import insert_attempt, insert_attempt_answers, get_attempt, update_question_scores
from schemas import QuestionOut
from database.companion_bulk import import_bulk

MAX_QUESTIONS = 400
from database.choice_options import KEYS


def fail(message, status=400):
    raise HTTPException(status_code=status, detail=message)


def _json(value):
    return json.loads(value) if isinstance(value, str) else value


def _number(value, default, low, high):
    try:
        n = float(default if value is None or value == "" else value)
    except (ValueError, TypeError):
        fail("Invalid mock marking or timing value.")
    if not math.isfinite(n) or not low <= n <= high:
        fail("Mock marking or timing value is out of range.")
    return n


def _count(value, default=10):
    n = _number(value, default, 1, MAX_QUESTIONS)
    if n != int(n):
        fail("Question count must be a whole number.")
    return int(n)


def _rows(conn, sql, params=()):
    c = conn.cursor(dictionary=True)
    try:
        c.execute(sql, params)
        return c.fetchall()
    finally:
        c.close()


def _one(conn, sql, params=()):
    return next(iter(_rows(conn, sql, params)), None)


def _write(conn, sql, params=()):
    c = conn.cursor()
    try:
        c.execute(sql, params)
    finally:
        c.close()


def authorize_config(conn, uid, mock_id, config, previous=None):
    """Stamp the server-verified owner; retained shared sources may not be swapped."""
    cfg = dict(config or {})
    previous = previous or {}
    old = previous.get("question_config") or {}
    allowed = {str(b.get("mock_test_id")): b.get("source_owner_id")
               for b in old.get("batches", []) if b.get("kind") == "existing"}
    if previous.get("mock_test_id"):
        allowed[str(previous["mock_test_id"])] = old.get("direct_source_owner_id")

    def owner(source_id):
        row = _one(conn, "SELECT user_id FROM mock_tests WHERE mock_test_id=%s AND is_active=TRUE", (source_id,))
        if not row or (row["user_id"] != uid and allowed.get(str(source_id)) != row["user_id"]):
            fail("Selected mock is not available to this account.", 403)
        return row["user_id"]

    cfg.pop("direct_source_owner_id", None)
    if mock_id:
        cfg["direct_source_owner_id"] = owner(mock_id)
    batches = cfg.get("batches", [])
    if not isinstance(batches, list) or len(batches) > 100:
        fail("Invalid question batches.")
    clean = []
    for b in batches:
        if not isinstance(b, dict):
            fail("Invalid question batch.")
        b = dict(b)
        b.pop("source_owner_id", None)
        if b.get("kind") == "existing":
            if not b.get("mock_test_id"):
                fail("Choose an existing mock.")
            b["source_owner_id"] = owner(b["mock_test_id"])
        if b.get("kind")=="bulk":
            prior=next((x for x in old.get("batches",[]) if x.get("kind")=="bulk" and x.get("id")==b.get("id")),None)
            if b.get("raw_text"):
                ids=import_bulk(conn,b["raw_text"])
            elif prior and prior.get("question_ids"):
                ids=prior["question_ids"]
            else:
                fail("Paste valid question JSON for this batch.")
            count=_count(b.get("count"),len(ids))
            if count>len(ids):
                fail("Bulk batch contains fewer distinct questions than requested.")
            b={k:v for k,v in b.items() if k in ("id","kind","label")}
            b.update({"question_ids":ids,"count":count})
        clean.append(b)
    cfg["batches"] = clean
    return cfg


def _source_pool(conn, mock_id, expected_owner, fallback_owner):
    owner = expected_owner if expected_owner is not None else fallback_owner
    return [r["question_id"] for r in _rows(conn, """
        SELECT q.question_id FROM mock_test_questions mq
        JOIN mock_tests m ON m.mock_test_id=mq.mock_test_id
        JOIN questions q ON q.question_id=mq.question_id
        WHERE m.mock_test_id=%s AND m.user_id=%s AND m.is_active=TRUE AND q.is_active=TRUE
        ORDER BY mq.sequence""", (mock_id, owner))]


def _revision_pool(conn, uid, segment, cfg):
    local_date = datetime.now(timezone.utc).astimezone(plan_time(segment, 0).tzinfo).date()
    start = plan_time({**segment, "block_date":str(local_date-timedelta(days=1))}, 0).astimezone(timezone.utc).replace(tzinfo=None)
    end = start + timedelta(days=1)
    sql = """SELECT DISTINCT q.question_id FROM test_attempt_answers a
        JOIN test_attempts t ON t.attempt_id=a.attempt_id
        JOIN questions q ON q.question_id=a.question_id
        WHERE t.user_id=%s AND t.started_at >= %s AND t.started_at < %s
        AND a.is_correct=FALSE AND a.selected_answer IS NOT NULL AND q.is_active=TRUE"""
    params = [uid,start,end]
    if cfg.get("subject_id") not in (None,"","all"):
        sql += " AND q.subject_id=%s"
        params.append(int(cfg["subject_id"]))
    return [r["question_id"] for r in _rows(conn, sql, params)]


def _allocate(pools):
    """Bipartite assignment lets an overlapping broad batch yield to a narrower batch."""
    slots = [(idx, n) for idx, (_, count, _) in enumerate(pools) for n in range(count)]
    if len(slots) > MAX_QUESTIONS:
        fail(f"A mock can contain at most {MAX_QUESTIONS} questions.")
    matched = {}
    assignments = {}
    def assign(slot, seen):
        for qid in pools[slot[0]][2]:
            if qid in seen:
                continue
            seen.add(qid)
            other = matched.get(qid)
            if other is None or assign(other, seen):
                matched[qid] = slot
                assignments[slot] = qid
                return True
        return False
    for slot in sorted(slots, key=lambda s: len(pools[s[0]][2])):
        if not assign(slot, set()):
            fail("Not enough distinct questions for " + pools[slot[0]][0] + ". Reduce the batch count or broaden its filters.")
    return [(assignments[slot], pools[slot[0]][0]) for slot in slots]


def compose(conn, uid, segment):
    cfg = segment.get("question_config") or {}
    block = _one(conn,"SELECT created_by FROM study_blocks WHERE block_id=%s",(segment["block_id"],))
    fallback = block["created_by"] if block else uid
    batches = cfg.get("batches") or []
    revision = cfg.get("revision") or {}
    requested = sum(_count(b.get("count")) for b in batches) + (_count(revision.get("count")) if revision.get("enabled") else 0)
    if requested > MAX_QUESTIONS:
        fail(f"A mock can contain at most {MAX_QUESTIONS} questions.")
    pools = []
    for i, b in enumerate(batches):
        kind = b.get("kind")
        label = str(b.get("label") or f"Batch {i+1}")[:255]
        count = _count(b.get("count"))
        if kind == "existing":
            ids = _source_pool(conn, b.get("mock_test_id"), b.get("source_owner_id"), fallback)
        elif kind == "4tier":
            filters = {k:int(b[k]) for k in ("subject_id","sub_subject_id","topic_id","sub_topic_id") if b.get(k) not in (None,"","all")}
            # Existing bank filters and history are scoped to the authenticated student.
            filters.update({k:b[k] for k in ("history","difficulty","rating","source","asked_in","popularity") if b.get(k) not in (None,"","all")})
            if cfg.get("fresh") and "history" not in filters:
                filters["history"] = "unattempted"
            ids = [r["question_id"] for r in get_random_questions(conn, user_id=uid, limit=max(requested, count), allow_all=True, **filters)]
        elif kind == "attempt":
            ids = [r["question_id"] for r in _rows(conn, """SELECT a.question_id FROM test_attempt_answers a
                JOIN test_attempts t ON t.attempt_id=a.attempt_id JOIN questions q ON q.question_id=a.question_id
                WHERE t.user_id=%s AND t.attempt_id=%s AND q.is_active=TRUE""", (uid,b.get("attempt_id")))]
        elif kind == "picked":
            ids = [r["question_id"] for r in _rows(conn, """SELECT a.question_id FROM custom_mock_test_questions a
                JOIN custom_mock_tests t ON t.custom_mock_test_id=a.custom_mock_test_id JOIN questions q ON q.question_id=a.question_id
                WHERE t.user_id=%s AND t.custom_mock_test_id=%s AND q.is_active=TRUE""",(uid,b.get("custom_mock_test_id")))]
        elif kind == "bulk":
            pool=b.get("question_ids") or []
            if not pool:
                fail("Save the bulk JSON batch before starting.")
            slots=",".join(["%s"]*len(pool))
            ids=[r["question_id"] for r in _rows(conn,f"SELECT question_id FROM questions WHERE question_id IN ({slots}) AND is_active=TRUE",pool)]
        else:
            fail("Unsupported question batch: " + str(kind))
        ids = list(dict.fromkeys(ids))
        if kind != "4tier":
            random.shuffle(ids)
        pools.append((label,count,ids))
    if revision.get("enabled"):
        ids = _revision_pool(conn,uid,segment,revision)
        random.shuffle(ids)
        pools.append(("Yesterday’s mistakes",_count(revision.get("count")),ids))
    if not pools and segment.get("mock_test_id"):
        ids = _source_pool(conn,segment["mock_test_id"],cfg.get("direct_source_owner_id"),fallback)
        if not ids:
            fail("Linked mock has no available questions.")
        if len(ids)>MAX_QUESTIONS:
            fail(f"A mock can contain at most {MAX_QUESTIONS} questions.")
        pools.append(("Existing Mock",len(ids),ids))
    if not pools:
        fail("Add at least one question before starting this mock.")
    selected = _allocate(pools)
    if cfg.get("shuffle") and not cfg.get("group"):
        random.shuffle(selected)
    elif cfg.get("shuffle"):
        # Group order preserved, shuffle within each group.
        for idx, (label,count,_) in enumerate(pools):
            start = sum(x[1] for x in pools[:idx])
            subset = selected[start:start+count]
            random.shuffle(subset)
            selected[start:start+count] = subset
    return selected


def _paper_question(row, shuffle_options=False):
    q = QuestionOut.model_validate(row).model_dump(mode="json")
    q["correct_answer"] = (q["correct_answer"] or "").lower()
    # Only presentation fields used by the existing rich-question renderer.
    content = q.get("content_json")
    if isinstance(content,list):
        q["content_json"] = [{k:v for k,v in b.items() if k in ("type","content","text","url")}
                             for b in content if isinstance(b,dict)]
    elif isinstance(content,dict):
        content = {k:v for k,v in content.items() if k in ("html","text","preamble","statements","sub_question","question","table_data","assertion","reason","items","passage")}
        for key in ("statements","items"):
            if isinstance(content.get(key),list):
                content[key] = [{"text":x.get("text","")} for x in content[key] if isinstance(x,dict)]
        if isinstance(content.get("table_data"),dict):
            content["table_data"] = {k:[{"id":x.get("id",""),"text":x.get("text","")} for x in content["table_data"].get(k,[]) if isinstance(x,dict)] for k in ("column_a","column_b")}
        q["content_json"] = content
    options = q.get("options_json")
    if options:
        options = [{k:o.get(k,"") for k in ("id","text","html","image")} for o in options]
        for o in options:
            o["id"] = str(o["id"]).lower()
        q["options_json"] = options
        valid = [o["id"] for o in options]
    else:
        valid = [key for key in KEYS if q.get("option_"+key)]
    if len(valid)<2 or len(set(valid))!=len(valid) or any(k not in KEYS for k in valid) or q["correct_answer"] not in valid:
        fail("A selected question has unsupported or invalid answer options. Edit the question bank before starting.")
    if shuffle_options:
        shuffled = list(valid); random.shuffle(shuffled)
        mapping = dict(zip(shuffled, valid))
        if options:
            by_id = {o["id"]:o for o in options}
            q["options_json"] = [{**by_id[old],"id":new} for old,new in mapping.items()]
        if q.get("options_json_hi"):
            translated = {str(o.get("id","")).lower():o for o in q["options_json_hi"]}
            q["options_json_hi"] = ([{**translated[old],"id":new} for old,new in mapping.items()]
                                    if all(k in translated for k in mapping) else None)
        previous = {key:q.get("option_"+key) for key in KEYS}
        for old,new in mapping.items():
            q["option_"+new] = previous[old]
        q["correct_answer"] = mapping[q["correct_answer"]]
        # Existing solution may refer to original option labels, so record how they map.
        note = "Option order shuffled; original labels: " + ", ".join(f"{new.upper()} = original {old.upper()}" for old,new in mapping.items())
        q["explanation"] = note + "\n\n" + (q.get("explanation") or "")
        if q.get("explanation_json"):
            q["explanation_json"] = [{"type":"text","content":note},*q["explanation_json"]]
    return q


def get_run(conn, uid, *, test_id=None, run_id=None, lock=False):
    if not (test_id or run_id):
        return None
    col = "test_id" if test_id else "run_id"
    row = _one(conn,f"SELECT * FROM study_segment_mock_runs WHERE {col}=%s" + (" FOR UPDATE" if lock else ""), (test_id or run_id,))
    if row and row["user_id"] != uid:
        fail("Test not found.",404)
    return row


def public_run(run):
    cfg = _json(run["config_snapshot"])
    return {"runId":run["run_id"],"status":run["run_status"],"attemptId":run.get("attempt_id"),
            "startedAt":_aware(run["started_at"]).isoformat(),"expiresAt":_aware(run["expires_at"]).isoformat(),
            "serverNow":datetime.now(timezone.utc).isoformat(),"durationSeconds":run["duration_seconds"],"currentIndex":run["current_index"],
            "answersDraft":_json(run["answers_draft"]) if run["run_status"]=="in_progress" else {},
            "positive":cfg["positive"],"negative":cfg["negative"],"maxScore":cfg["positive"]*len(_json(run["paper_snapshot"])),
            "segmentId":run["source_segment_id"],"planId":cfg["plan_id"],"returnPath":"/companion"}


def claim_device(conn,run,device,release=False):
    """One active browser per attempt. A closed tab stops renewing its lease."""
    if not run or run["run_status"]!="in_progress":
        return
    try:
        device=str(uuid.UUID(str(device)))
    except ValueError:
        fail("Refresh this page to continue the mock.",409)
    claimed=_one(conn,"""INSERT INTO study_mock_devices AS d(run_id,device_id)
        VALUES (%s,%s) ON CONFLICT (run_id) DO UPDATE
        SET device_id=excluded.device_id,refreshed_at=clock_timestamp()
        WHERE d.device_id=excluded.device_id OR d.refreshed_at<clock_timestamp()-interval '60 seconds'
        RETURNING run_id""",(run["run_id"],device))
    if not claimed:
        fail("This attempt is active on another device. Save and return there, or close it and wait one minute.",409)
    if release:
        _write(conn,"DELETE FROM study_mock_devices WHERE run_id=%s",(run["run_id"],))


def shared_question(q):
    private={"user_added_explanation","user_added_explanation_updated_at","user_given_rating",
             "user_given_rating_updated_at","test_id","latest_attempt_id","is_reported"}
    return {k:v for k,v in q.items() if k not in private}


def setup_summary(cfg, duration, count):
    return {"title":cfg["title"], "durationSeconds":duration,
            "parts":[{"name":"Full mock","count":count,"marks":count*cfg["positive"]}],
            "schemes":[[cfg["positive"],cfg["negative"]]]}


def start_run(conn, uid, segment_id, reattempt=False, now=None, preview=False):
    now = _aware(now) or datetime.now(timezone.utc)
    row = _one(conn, """SELECT s.segment_id FROM study_block_segments s JOIN study_blocks b ON b.block_id=s.block_id
        WHERE s.segment_id=%s AND s.archived_at IS NULL AND b.archived_at IS NULL FOR UPDATE OF b,s""",(segment_id,))
    if not row:
        fail("Activity not found.",404)
    seg = get_segment_with_plan(conn,segment_id)
    member = get_plan_membership(conn,seg["plan_id"],uid)
    if not member or member["role"] not in ("owner","admin","editor","viewer"):
        fail("You do not have permission to start this mock.",403)
    if seg["mode"]!="mock":
        fail("This activity is not a mock test.")
    latest = _one(conn, """SELECT * FROM study_segment_mock_runs WHERE source_segment_id=%s AND user_id=%s
        ORDER BY started_at DESC,run_id DESC LIMIT 1 FOR UPDATE""",(segment_id,uid))
    if preview and latest and (not reattempt or (
            latest["run_status"]=="in_progress" and now < _aware(latest["expires_at"]))):
        return {"test_id":latest["test_id"]}
    if latest and latest["run_status"]=="in_progress":
        if now >= _aware(latest["expires_at"]):
            finalize_run(conn,latest,now=now)
            latest = get_run(conn,uid,run_id=latest["run_id"])
        else:
            return {"test_id":latest["test_id"],"next_attempt_no":1,"companion":public_run(latest)}
    if latest and not reattempt:
        return {"test_id":latest["test_id"],"next_attempt_no":1,"companion":public_run(latest)}
    if seg["block_locked"] or seg["segment_locked"]:
        fail("This activity is locked.",409)
    if now < plan_time(seg,seg["block_start_minute"]):
        fail("Mock Test unlocks when the Study Block begins.",403)
    # The block/segment row lock above serializes first starts and configuration edits.
    config = [seg.get("mock_test_id"),seg.get("question_config") or {}]
    revision = hashlib.sha256(json.dumps(config,sort_keys=True,default=str).encode()).hexdigest()
    shared = _one(conn, """SELECT paper_snapshot,config_snapshot,duration_seconds
        FROM study_segment_mock_runs WHERE source_segment_id=%s
          AND config_snapshot->>'plan_id'=%s AND config_snapshot->>'revision'=%s
        ORDER BY started_at,run_id LIMIT 1""",(segment_id,seg["plan_id"],revision))
    if shared:
        paper = [shared_question(q) for q in _json(shared["paper_snapshot"])]
        cfg = {**_json(shared["config_snapshot"]),"title":seg["title"]}
        duration = shared["duration_seconds"]
        if preview:
            return setup_summary(cfg,duration,len(paper))
        test_id = create_test(conn,None,None,None,None,len(paper))
        insert_test_questions(conn,test_id,[q["question_id"] for q in paper])
    else:
        selected = compose(conn,uid,seg)
        qcfg = seg.get("question_config") or {}
        duration = round(60 * (_number(qcfg.get("total_minutes"),len(selected),1,1440) if qcfg.get("timing_mode")=="total"
                        else _number(qcfg.get("minutes_per_question"),1,1/60,120)*len(selected)))
        if duration > 86400:
            fail("Mock duration cannot exceed one day.")
        cfg = {"title":seg["title"],"plan_id":seg["plan_id"],"revision":revision,
               "positive":_number(qcfg.get("positive"),2,0,1000),
               "negative":abs(_number(qcfg.get("negative"),0.5,-1000,1000))}
        if preview:
            return setup_summary(cfg,duration,len(selected))
        test_id = create_test(conn,None,None,None,None,len(selected))
        insert_test_questions(conn,test_id,[qid for qid,_ in selected])
        paper = []
        for row, (_,label) in zip(get_test_questions(conn,test_id,uid), selected, strict=True):
            row["section_name"] = label if qcfg.get("group") else None
            paper.append(shared_question(_paper_question(row,bool(qcfg.get("options")))))
    run_id = str(uuid.uuid4())
    _write(conn,"""INSERT INTO study_segment_mock_runs
        (run_id,segment_id,source_segment_id,user_id,test_id,started_at,expires_at,duration_seconds,config_snapshot,paper_snapshot)
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s::jsonb,%s::jsonb)""",
        (run_id,segment_id,segment_id,uid,test_id,now,now+timedelta(seconds=duration),duration,json.dumps(cfg),json.dumps(paper)))
    _write(conn,"""INSERT INTO study_segment_progress(segment_id,user_id,state,completion_percent,recorded_seconds,active_since)
        VALUES (%s,%s,'in_progress',0,0,%s) ON CONFLICT (segment_id,user_id) DO UPDATE SET
        state='in_progress',completion_percent=0,recorded_seconds=0,active_since=EXCLUDED.active_since,updated_at=CURRENT_TIMESTAMP""",(segment_id,uid,now))
    run = get_run(conn,uid,run_id=run_id)
    return {"test_id":test_id,"next_attempt_no":1,"companion":public_run(run)}


def _clean_answers(run, answers, now):
    paper = {q["question_id"]:q for q in _json(run["paper_snapshot"])}
    cleaned = {}
    remaining = max(0,min(run["duration_seconds"],int((now-_aware(run["started_at"])).total_seconds())))
    for a in answers:
        qid = a.get("question_id")
        if qid not in paper or qid in cleaned:
            fail("Answer does not belong to this mock or is duplicated.")
        selected = (a.get("selected_answer") or "").lower() or None
        q = paper[qid]
        valid = [o["id"] for o in q["options_json"]] if q.get("options_json") else [k for k in KEYS if q.get("option_"+k)]
        if selected and selected not in valid:
            fail("Invalid answer option.")
        seconds = min(remaining,max(0,int(a.get("time_spent_seconds") or 0)))
        remaining -= seconds
        cleaned[qid] = {"question_id":qid,"selected_answer":selected,
            "was_marked_review":bool(a.get("was_marked_review")),"is_watch_out":bool(a.get("is_watch_out")),
            "time_spent_seconds":seconds}
    return cleaned


def save_draft(conn, uid, run_id, answers, index, now=None):
    now = _aware(now) or datetime.now(timezone.utc)
    run = get_run(conn,uid,run_id=run_id,lock=True)
    if not run:
        fail("Mock not found.",404)
    if run["run_status"]=="in_progress" and now>=_aware(run["expires_at"]):
        finalize_run(conn,run,now=now)
        run = get_run(conn,uid,run_id=run_id)
    if run["run_status"]=="in_progress":
        clean = _clean_answers(run,answers,now)
        if not 0<=index<len(_json(run["paper_snapshot"])):
            fail("Invalid current question.")
        _write(conn,"""UPDATE study_segment_mock_runs SET answers_draft=%s::jsonb,current_index=%s,updated_at=CURRENT_TIMESTAMP
            WHERE run_id=%s""",(json.dumps(clean),index,run_id))
        run = get_run(conn,uid,run_id=run_id)
    return public_run(run)


def finalize_run(conn, run, answers=None, now=None):
    now = _aware(now) or datetime.now(timezone.utc)
    # Callers hold a row lock; duplicate requests return the same attempt.
    if run["attempt_id"]:
        return get_attempt(conn,run["attempt_id"])
    if run["run_status"]!="in_progress":
        fail("Mock is no longer active.",409)
    expired = now>=_aware(run["expires_at"])
    if expired or answers is None:
        clean = _json(run["answers_draft"])
    else:
        clean = _clean_answers(run,answers,now)
    paper = _json(run["paper_snapshot"])
    cfg = _json(run["config_snapshot"])
    graded = []
    for q in paper:
        a = {"question_id":q["question_id"],"selected_answer":None,"was_marked_review":False,"is_watch_out":False,"time_spent_seconds":0,
             **clean.get(q["question_id"],{})}
        a["is_correct"] = a["selected_answer"] is not None and a["selected_answer"]==q["correct_answer"]
        graded.append(a)
    elapsed=max(0,min(run["duration_seconds"],int((now-_aware(run["started_at"])).total_seconds())))
    aid,*_ = insert_attempt(conn,run["test_id"],run["user_id"],_aware(run["started_at"]).astimezone(timezone.utc).isoformat(),
                           elapsed,graded,len(paper),marks_correct=cfg["positive"],marks_incorrect=-cfg["negative"])
    insert_attempt_answers(conn,aid,graded)
    update_question_scores(conn,graded)
    _write(conn,"""UPDATE study_segment_mock_runs SET run_status='submitted',attempt_id=%s,
        submitted_at=%s,updated_at=CURRENT_TIMESTAMP WHERE run_id=%s""",(aid,now,run["run_id"]))
    if run["segment_id"]:
        _write(conn,"""UPDATE study_segment_progress SET state='completed',completion_percent=100,recorded_seconds=%s,
            active_since=NULL,auto_partial=FALSE,updated_at=CURRENT_TIMESTAMP WHERE segment_id=%s AND user_id=%s""",
            (elapsed,run["segment_id"],run["user_id"]))
    return get_attempt(conn,aid)


def fetch_run_test(conn, uid, test_id, now=None):
    now = _aware(now) or datetime.now(timezone.utc)
    run = get_run(conn,uid,test_id=test_id,lock=True)
    if not run:
        return None
    if run["run_status"]=="in_progress" and now>=_aware(run["expires_at"]):
        finalize_run(conn,run,now=now)
        run=get_run(conn,uid,test_id=test_id)
    questions = _json(run["paper_snapshot"])
    if run["run_status"]=="in_progress":
        questions = [{**q,"correct_answer":"","explanation":None,"explanation_json":None,"explanation_json_hi":None,"user_added_explanation":None}
                     for q in questions]
    return {"test_id":test_id,"test_name":_json(run["config_snapshot"])["title"],"next_attempt_no":1,
            "is_mock_test":True,"questions":questions,"companion":public_run(run)}

def finalize_due_runs(conn, uid):
    """Settle overdue runs on dashboard visits even if the runner tab was closed."""
    now=datetime.now(timezone.utc)
    due=_rows(conn,"SELECT * FROM study_segment_mock_runs WHERE user_id=%s AND run_status='in_progress' AND expires_at<=%s ORDER BY run_id FOR UPDATE",(uid,now))
    for run in due:
        finalize_run(conn,run,now=now)
    if due:
        conn.commit()
    return len(due)


def _option_texts(question):
    options = question.get("options_json")
    if options:
        return {item["id"]: json.dumps({k:v for k,v in item.items() if k!="id"},sort_keys=True)
                for item in options}
    return {key:question["option_"+key] for key in KEYS if question.get("option_"+key)}


def comparison(conn, run):
    """Compare submitted rounds only, using the viewer's option order."""
    if run["run_status"] != "submitted":
        return {}
    plan_id = _json(run["config_snapshot"])["plan_id"]
    uid = run["user_id"]
    if not get_plan_membership(conn,plan_id,uid):
        return {}
    rows = _rows(conn, """
        WITH rounds AS (
          SELECT r.*,row_number() OVER (PARTITION BY r.user_id,r.config_snapshot->>'revision' ORDER BY r.started_at,r.run_id) AS round_no
          FROM study_segment_mock_runs r
          JOIN study_plan_members m ON m.user_id=r.user_id AND m.plan_id=%s
          WHERE r.source_segment_id=%s AND r.config_snapshot->>'plan_id'=%s AND r.run_status='submitted'
            AND r.config_snapshot->>'revision' IS NOT DISTINCT FROM %s
        )
        SELECT r.user_id,r.round_no,r.paper_snapshot,r.config_snapshot,COALESCE(NULLIF(u.name,''),u.username) AS name,
               a.score,a.total_questions,a.correct_count,a.incorrect_count,a.unanswered_count,a.accuracy,a.time_taken,
               (SELECT json_object_agg(x.question_id,x.selected_answer) FROM test_attempt_answers x
                WHERE x.attempt_id=a.attempt_id) AS choices
        FROM rounds r JOIN users u ON u.user_id=r.user_id
        JOIN test_attempts a ON a.attempt_id=r.attempt_id AND a.user_id=r.user_id
        WHERE r.round_no=(SELECT round_no FROM rounds WHERE run_id=%s AND user_id=%s)
        ORDER BY (r.user_id=%s) DESC,r.user_id
    """,(plan_id,run["source_segment_id"],plan_id,_json(run["config_snapshot"]).get("revision"),run["run_id"],uid,uid))
    if not rows:
        return {}
    result = {"attemptNo":_one(conn,"""SELECT count(*) AS n FROM study_segment_mock_runs
        WHERE source_segment_id=%s AND user_id=%s AND run_status='submitted'
        AND (started_at,run_id)<=(%s,%s)""",(run["source_segment_id"],uid,run["started_at"],run["run_id"]))["n"]}
    if len(rows)<2 or _one(conn,"""SELECT 1 FROM study_segment_mock_runs WHERE user_id=%s
            AND source_segment_id=%s AND run_status='in_progress'""",(uid,run["source_segment_id"])):
        return result
    paper = {q["question_id"]:q for q in _json(run["paper_snapshot"])}
    members = []
    for row in rows:
        mine = row["user_id"]==uid
        choices = _json(row["choices"]) or {}
        mapped = {}
        for question in _json(row["paper_snapshot"]):
            qid = question["question_id"]
            ref = paper.get(qid)
            if not ref or qid not in choices:
                continue
            selected = choices[qid]
            if mine or not selected or _json(run["config_snapshot"]).get("revision"):
                mapped[qid] = selected
                continue
            source = _option_texts(question)
            target = _option_texts(ref)
            matches = [key for key,value in target.items() if value==source.get(selected)]
            if len(matches)==1:
                mapped[qid] = matches[0]
        members.append({"name":row["name"],"mine":mine,"answers":mapped,
            "correct":row["correct_count"],"wrong":row["incorrect_count"],"skipped":row["unanswered_count"],
            "score":row["score"],"max":row["total_questions"]*_json(row["config_snapshot"])["positive"],
            "total":row["total_questions"],"accuracy":row["accuracy"],"seconds":row["time_taken"]})
    result["members"] = members
    return result
