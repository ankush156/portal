"""Owner-scoped PYQ sessions. Submitted snapshots intentionally survive source deletion."""
from datetime import datetime, timezone, timedelta
from urllib.parse import urlencode
import json
import uuid

from database.companion_mock import _one, _rows, _write, fail, _json

ALIASES = {
    "General Intelligence and Reasoning": "Reasoning", "Logical Reasoning": "Reasoning",
    "Reasoning and General Intelligence": "Reasoning", "English Language & Comprehension": "English",
    "English Comprehension": "English", "English Language": "English",
    "English Language and Comprehension": "English", "Mathematical Abilities": "Quantitative Aptitude",
    "Computer Knowledge Test": "Computer Knowledge",
}


def subject(name):
    return ALIASES.get(name, name)


def catalogue(conn, uid, org, exam):
    if not exam:
        return _rows(conn, """SELECT organisation AS org,exam_name AS exam,count(*) AS papers
            FROM pyq_tests t WHERE EXISTS (SELECT 1 FROM pyq_questions q WHERE q.test_id=t.test_id AND q.is_active)
            GROUP BY 1,2 ORDER BY 1,2""")
    papers = {}
    for row in _rows(conn, """SELECT t.test_id AS id,t.name,t.tier,t.year,t.held_on AS date,t.shift,
            q.section_name,count(*) AS n,min(q.ss_no) AS first_section
        FROM pyq_tests t JOIN pyq_questions q USING(test_id)
        WHERE t.organisation=%s AND t.exam_name=%s AND q.is_active
        GROUP BY t.test_id,q.section_name ORDER BY t.held_on DESC NULLS LAST,t.shift,t.test_id,first_section""", (org,exam)):
        section = subject(row.pop("section_name"))
        count = row.pop("n")
        row.pop("first_section")
        p = papers.setdefault(row["id"], dict(row, sections={}, history={}))
        p["sections"][section] = p["sections"].get(section,0) + count
    for r in _rows(conn, """SELECT s.paper,s.section,s.id,s.submitted,s.deadline,
        s.result->>'score' AS score,s.result->>'max_marks' AS maximum
        FROM pyq_sessions s JOIN pyq_tests t ON t.test_id=s.paper
        WHERE s.user_id=%s AND t.organisation=%s AND t.exam_name=%s
        AND (submitted IS NOT NULL OR deadline>clock_timestamp()) ORDER BY submitted""",(uid,org,exam)):
        if r["paper"] in papers:
            item = papers[r["paper"]]["history"].setdefault(r["section"],{})
            if r["submitted"]:
                item["latest"] = r
            else:
                item["deadline"] = r["deadline"]
                item["resume"] = r["id"]
    return list(papers.values())


def snapshot(conn, paper, section):
    rows = _rows(conn, """SELECT q.question_id,q.section_name,q.topic_name,q.options_json,q.options_json_hi,
        q.content_json,q.content_json_hi,q.comprehensive_en,q.comprehensive_hi,
        s.correct_answer,s.pos_marks,s.neg_marks,s.explanation_json,s.explanation_json_hi
        FROM pyq_questions q LEFT JOIN pyq_solutions s USING(test_id,question_id)
        WHERE q.test_id=%s AND q.is_active ORDER BY q.ss_no,q.qs_no,q.question_id""",(paper,))
    questions = []
    for q in rows:
        q["section_name"] = subject(q["section_name"])
        if section and q["section_name"] != section:
            continue
        for suffix, lang in [("", "en"),("_hi","hi")]:
            passage = q.pop("comprehensive_"+lang)
            key = "content_json"+suffix
            if passage and q[key]:
                parts = _json(q[key])
                q[key] = [{"type":"html","content":passage}] + (parts if isinstance(parts,list) else [parts])
        q["correct_answer"] = (q["correct_answer"] or "").strip().lower()
        for field in ("pos_marks","neg_marks"):
            if q[field] is not None:
                q[field] = abs(float(q[field]))
        questions.append(q)
    if not questions:
        fail("No active questions for this paper or section.",404)
    return questions


def setup(conn,uid,paper,section):
    active = _one(conn, """SELECT id FROM pyq_sessions WHERE user_id=%s AND paper=%s
        AND section=%s AND submitted IS NULL AND deadline>clock_timestamp()""",(uid,paper,section))
    if active:
        return {"resume": active["id"]}
    t = _one(conn,"SELECT * FROM pyq_tests WHERE test_id=%s",(paper,))
    if not t:
        fail("Paper not found.",404)
    times = {r["subject"]: r["minutes"] for r in _rows(conn,
        "SELECT subject,minutes FROM pyq_section_minutes WHERE organisation=%s AND exam=%s AND tier=%s",
        (t["organisation"],t["exam_name"],t["tier"]))}
    rows = _rows(conn, """SELECT section_name,q.marks,s.pos_marks,s.neg_marks,s.correct_answer
        FROM pyq_questions q LEFT JOIN pyq_solutions s USING(test_id,question_id)
        WHERE q.test_id=%s AND q.is_active ORDER BY ss_no,qs_no,q.question_id""",(paper,))
    parts = {}
    schemes = set()
    practice = False
    for q in rows:
        name = subject(q["section_name"])
        if section and name != section:
            continue
        part = parts.setdefault(name,dict(name=name,count=0,marks=0,minutes=times.get(name)))
        part["count"] += 1
        part["marks"] += float(q["pos_marks"] if q["pos_marks"] is not None else q["marks"] or 0)
        if not q["correct_answer"] or q["pos_marks"] is None or q["neg_marks"] is None:
            practice = True
        else:
            schemes.add((float(q["pos_marks"]),abs(float(q["neg_marks"]))))
    if not parts:
        fail("No questions available.",404)
    if not section and len(parts)==1:
        next(iter(parts.values()))["minutes"] = t["duration_minutes"]
    if not all(p["minutes"] for p in parts.values()):
        fail("Section timing is missing for this paper.")
    return dict(title=t["name"],exam=t["organisation"]+" "+t["exam_name"],tier=t["tier"],year=t["year"],
                parts=list(parts.values()),practice=practice,schemes=sorted(schemes),
                minutes=times[section] if section else t["duration_minutes"],
                returnPath="/previous-year?"+urlencode(dict(org=t["organisation"],exam=t["exam_name"],section=section)))


def build_timing(questions,settings):
    names = list(dict.fromkeys(q["section_name"] for q in questions))
    if set(settings["seconds"]) != set(names):
        fail("Sections have changed. Please reload the instructions.",409)
    end = 0
    parts = []
    for name in names:
        seconds = settings["seconds"][name]
        if not 60 <= seconds <= 86400:
            fail("Choose between 1 and 1440 minutes per section.")
        end += seconds
        parts.append(dict(name=name,end=end,seconds=seconds))
    return dict(parts=parts,language=settings["language"],locked=0)


def position(timing,elapsed):
    return next((i for i,p in enumerate(timing["parts"]) if p["end"]>elapsed),len(timing["parts"]))


def transition(timing,elapsed,advance):
    index = position(timing,elapsed)
    if advance and index<len(timing["parts"])-1 and timing["parts"][index]["name"]==advance:
        unused = timing["parts"][index]["end"]-elapsed
        for p in timing["parts"][index:]:
            p["end"] -= unused
        index += 1
    return index


def merge_draft(r,answers,index):
    """Preserve closed sections. Accept the first synced draft after an offline boundary."""
    timing = r["timing"]
    previous = r["draft"].get("answers",{})
    allowed = {p["name"] for p in timing["parts"][timing["locked"]:index+1]}
    incoming = {a["question_id"]:a for a in answers}
    for q in r["layout"]:
        key = q["id"]
        if q["name"] in allowed and key in incoming:
            previous[key] = incoming[key]
    return previous


def start(conn, uid, paper, section, device, settings):
    if not device:
        fail("Please enable local storage to start this test.")
    _one(conn,"SELECT pg_advisory_xact_lock(7312,%s)",(uid,))
    prior = _one(conn,"SELECT id,paper,section FROM pyq_sessions WHERE user_id=%s AND start_key=%s",
                 (uid,settings["key"]))
    if prior:
        if prior["paper"]!=paper or prior["section"]!=section:
            fail("Invalid start request.",409)
        return prior["id"]
    _write(conn,"""DELETE FROM pyq_sessions WHERE user_id=%s AND submitted IS NULL
        AND (deadline<clock_timestamp()-interval '24 hours' OR (deadline<=clock_timestamp() AND paper=%s AND section=%s))""",(uid,paper,section))
    existing = _one(conn,"""SELECT id,device,lease_until>clock_timestamp() AS busy FROM pyq_sessions
        WHERE user_id=%s AND paper=%s AND section=%s AND submitted IS NULL FOR UPDATE""",(uid,paper,section))
    if existing:
        if existing["busy"] and existing["device"] != device:
            fail("This attempt is already open on another device.",409)
        return existing["id"]
    t = _one(conn,"""SELECT t.*,m.minutes FROM pyq_tests t LEFT JOIN pyq_section_minutes m
        ON (t.organisation,t.exam_name,t.tier)=(m.organisation,m.exam,m.tier) AND m.subject=%s
        WHERE test_id=%s""",(section,paper))
    if not t:
        fail("This paper is no longer available.",404)
    minutes = t["minutes"] if section else t["duration_minutes"]
    if not minutes or minutes<=0:
        fail("Duration has not been configured for this test.")
    questions = snapshot(conn,paper,section)
    practice = any(q["correct_answer"] not in {"a","b","c","d","e"} or q["pos_marks"] is None or q["neg_marks"] is None for q in questions)
    timing = build_timing(questions,settings)
    timing["layout"] = [dict(id=q["question_id"],name=q["section_name"]) for q in questions]
    duration = timing["parts"][-1]["end"]
    rid = "pyq-"+uuid.uuid4().hex
    path = "/previous-year?"+urlencode(dict(org=t["organisation"],exam=t["exam_name"],section=section))
    title = t["name"]+" · "+(section or "Full Paper")
    _write(conn,"""INSERT INTO pyq_sessions(id,user_id,paper,section,title,return_path,device,lease_until,
        started,deadline,questions,practice,timing,start_key) VALUES(%s,%s,%s,%s,%s,%s,%s,clock_timestamp()+interval '25 seconds',
        clock_timestamp(),clock_timestamp()+%s*interval '1 second',%s,%s,%s,%s)""",
        (rid,uid,paper,section,title,path,device,duration,json.dumps(questions),practice,json.dumps(timing),settings["key"]))
    return rid


def owned(conn,uid,rid,lock=False):
    r = _one(conn,"SELECT * FROM pyq_sessions WHERE id=%s AND user_id=%s"+(" FOR UPDATE" if lock else ""),(rid,uid))
    if not r:
        fail("Attempt unavailable. Return to Previous Year Papers.",404)
    return r


def check_device(r,device,now,claim=False):
    if not device or (r["device"]!=device and (not claim or r["lease_until"]>now)):
        fail("This attempt is open on another device.",409)


def history(conn,uid,rid):
    return _rows(conn,"""SELECT s.id AS attempt_id,s.started::text AS started_at,
        row_number() OVER(ORDER BY s.submitted) AS attempt_no,s.result->>'score' AS score,
        s.result->>'accuracy' AS accuracy,s.result->>'total_questions' AS total_questions,
        s.result->>'time_taken' AS time_taken
        FROM pyq_sessions s JOIN pyq_sessions ref USING(user_id,paper,section)
        WHERE ref.id=%s AND s.user_id=%s AND s.submitted IS NOT NULL ORDER BY s.submitted DESC""",(rid,uid))


def test(conn,uid,rid,device):
    r = owned(conn,uid,rid,True)
    now = datetime.now(timezone.utc)
    if not r["submitted"]:
        if now>=r["deadline"]:
            fail("Time expired. Return to Previous Year Papers to start again.",410)
        check_device(r,device,now,True)
        _write(conn,"UPDATE pyq_sessions SET device=%s,lease_until=clock_timestamp()+interval '25 seconds' WHERE id=%s",(device,rid))
        for q in r["questions"]:
            q.update(correct_answer="",explanation_json=None,explanation_json_hi=None)
    cp = dict(pyq=True,runId=rid,attemptId=rid if r["submitted"] else None,
              status="submitted" if r["submitted"] else "in_progress",practice=r["practice"],
              durationSeconds=round((r["deadline"]-r["started"]).total_seconds()),
              expiresAt=r["deadline"].isoformat(),serverNow=now.isoformat(),returnPath=r["return_path"],
              answersDraft=r["draft"].get("answers",{}),currentIndex=r["draft"].get("index",0))
    if r["timing"] and not r["submitted"]:
        cp.update(parts=r["timing"]["parts"],language=r["timing"]["language"],startedAt=r["started"].isoformat())
    return dict(test_id=rid,test_name=r["title"],is_mock_test=True,companion=cp,
                next_attempt_no=len(history(conn,uid,rid))+1,questions=r["questions"])


def normalize(r,answers):
    by_id = {a["question_id"]:a for a in answers}
    result = []
    for q in r["questions"]:
        a = by_id.get(q["question_id"],{})
        value = a.get("selected_answer") or None
        if value and value not in {str(opt["id"]).lower() for opt in _json(q["options_json"])}:
            fail("Invalid answer option.")
        result.append(dict(question_id=q["question_id"],selected_answer=value,
            is_correct=bool(value and value==q["correct_answer"]),
            was_marked_review=bool(a.get("was_marked_review")),is_watch_out=bool(a.get("is_watch_out")),
            time_spent_seconds=max(0,int(a.get("time_spent_seconds",0)))))
    return result


def save(conn,uid,rid,device,answers,index,release,advance=None,language=None):
    r = _one(conn,"""SELECT id,device,started,deadline,submitted,timing,draft FROM pyq_sessions
        WHERE id=%s AND user_id=%s FOR UPDATE""",(rid,uid))
    if not r:
        fail("Session unavailable.",404)
    if r["submitted"]:
        return {"attemptId":rid}
    now = datetime.now(timezone.utc)
    check_device(r,device,now)
    if now>=r["deadline"]:
        return {"expired":True}
    draft = dict(index=index,answers={a["question_id"]:a for a in answers})
    timing = r["timing"]
    if timing:
        elapsed = (now-r["started"]).total_seconds()
        r["layout"] = timing["layout"]
        draft["answers"] = merge_draft(r,answers,position(timing,elapsed))
        idx = transition(timing,elapsed,advance)
        timing["locked"] = idx
        if language:
            timing["language"] = language
        r["deadline"] = r["started"]+timedelta(seconds=timing["parts"][-1]["end"])
    _write(conn,"""UPDATE pyq_sessions SET timing=%s,deadline=%s,draft=%s,lease_until=clock_timestamp()+%s*interval '1 second',
        device=%s WHERE id=%s""",(json.dumps(timing) if timing else None,r["deadline"],json.dumps(draft),0 if release else 25,"" if release else device,rid))
    return dict(saved=True,parts=timing["parts"] if timing else None,expiresAt=r["deadline"].isoformat(),
                serverNow=now.isoformat())


def grade(questions,answers,elapsed):
    correct = wrong = 0
    positive = penalty = maximum = 0
    sections = {}
    for q,a in zip(questions,answers):
        marks = q["pos_marks"]
        maximum += marks
        sec = sections.setdefault(q["section_name"],dict(score=0,maximum=0))
        sec["maximum"] += marks
        if a["is_correct"]:
            correct += 1
            positive += marks
            sec["score"] += marks
        elif a["selected_answer"]:
            wrong += 1
            penalty += q["neg_marks"]
            sec["score"] -= q["neg_marks"]
    n = len(questions)
    return dict(score=round(positive-penalty,4),max_marks=maximum,correct_count=correct,
        incorrect_count=wrong,unanswered_count=n-correct-wrong,total_questions=n,time_taken=elapsed,
        accuracy=round(100*correct/max(1,correct+wrong),2),completion_rate=round(100*(correct+wrong)/n,2),
        breakdown=dict(sections=sections,earned=positive,penalty=penalty,
            positive=questions[0]["pos_marks"],negative=questions[0]["neg_marks"],
            mixed=len({(q["pos_marks"],q["neg_marks"]) for q in questions})>1))


def finish(conn,uid,rid,device,answers,expired=False):
    r = owned(conn,uid,rid,True)
    if r["submitted"]:
        return dict(attempt_id=rid,**r["result"])
    now = datetime.now(timezone.utc)
    check_device(r,device,now)
    late = (now-r["deadline"]).total_seconds()
    # A reconnecting tab posts the frozen deadline payload. A released session
    # has no device and can never submit. A new start invalidates old drafts.
    if late>86400 or (late>10 and not expired):
        fail("This attempt expired.",410)
    if r["practice"]:
        _write(conn,"DELETE FROM pyq_sessions WHERE id=%s",(rid,))
        return {"practice":True,"returnPath":r["return_path"]}
    submitted = min(now,r["deadline"])
    if r["timing"]:
        r["layout"] = r["timing"]["layout"]
        idx = position(r["timing"],(submitted-r["started"]).total_seconds())
        answers = list(merge_draft(r,answers,idx).values())
    cleaned = normalize(r,answers)
    result = grade(r["questions"],cleaned,round((submitted-r["started"]).total_seconds()))
    _write(conn,"""UPDATE pyq_sessions SET submitted=%s,result=%s,answers=%s,draft='{}',device=''
        WHERE id=%s""",(submitted,json.dumps(result),json.dumps(cleaned),rid))
    return dict(attempt_id=rid,**result)


def detail(conn,uid,rid):
    r = owned(conn,uid,rid)
    if not r["submitted"]:
        fail("No submitted result.",404)
    info = dict(pyq=True,submittedAt=r["submitted"].isoformat(),returnPath=r["return_path"],paper=r["paper"],section=r["section"],
                maximum=r["result"]["max_marks"],**r["result"]["breakdown"])
    return dict(attempt_id=rid,test_id=rid,user_id=uid,started_at=r["started"].isoformat(),
                answers=r["answers"],companion=info,section_name=r["section"] or None,**r["result"])


def recent(conn,uid,limit):
    rows = _rows(conn,"""SELECT id,title,section,paper,started,result FROM pyq_sessions WHERE user_id=%s
        AND submitted IS NOT NULL ORDER BY started DESC,id DESC LIMIT %s""",(uid,limit))
    return [dict(attempt_id=r["id"],test_id=r["id"],started_at=r["started"].isoformat(),
                 subject_name="Previous Year",sub_subject_name=r["section"] or None,topic_name=None,
                 mock_name=r["title"],pyq_paper=r["paper"],pyq_section=r["section"],**r["result"]) for r in rows]
