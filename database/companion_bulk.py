"""Validate the approved standard question JSON; reuse canonical question records."""
import json
from fastapi import HTTPException
from database.models import (get_or_create_subject,get_or_create_sub_subject,get_or_create_topic,
                             get_or_create_sub_topic,hash_question,insert_question)
from database.database import is_postgres

from database.choice_options import KEYS, compatible

MAX_QUESTIONS=400


def _fail(index,message):
    raise HTTPException(status_code=400,detail=f"Bulk question {index}: {message}")


def parse_bulk(raw):
    if not isinstance(raw,str) or len(raw.encode("utf-8"))>2_000_000:
        _fail(1,"Paste valid JSON up to 2 MB.")
    try:
        payload=json.loads(raw)
    except (ValueError,TypeError):
        _fail(1,"Invalid JSON. Paste one object or an array.")
    rows=payload if isinstance(payload,list) else [payload]
    if not 1<=len(rows)<=MAX_QUESTIONS:
        _fail(1,"Provide 1–400 questions.")
    result=[]
    for index,q in enumerate(rows,1):
        if not isinstance(q,dict):
            _fail(index,"Expected a question object.")
        def string(value,label,limit,optional=False):
            if optional and value in (None,""):return None
            if not isinstance(value,str) or not value.strip() or len(value.strip())>limit:
                _fail(index,f"{label} must be nonempty text up to {limit} characters.")
            return value.strip()
        hierarchy={k:string(q.get(k),k,255) for k in ("subject","sub_subject","topic","sub_topic")}
        if q.get("question_type","standard")!="standard":
            _fail(index,"Only the supplied standard question JSON format is supported.")
        content=q.get("content_json")
        if not isinstance(content,dict) or set(content)!={"text"}:
            _fail(index,"content_json must contain question text.")
        stem=string(content.get("text"),"question text",30000)
        options=q.get("options_json")
        if not isinstance(options,list) or len(options) not in (4,5) or any(not isinstance(o,dict) for o in options):
            _fail(index,"Provide four or five options with IDs A–D or A–E.")
        if [str(o.get("id")).lower() for o in options]!=list(KEYS[:len(options)]) or any(set(o)!={"id","text"} for o in options):
            _fail(index,"Options must be ordered a, b, c, d, optionally e, and contain id and text.")
        clean_options=[{"id":o["id"].lower(),"text":string(o.get("text"),"option text",10000)} for o in options]
        if len({o["text"] for o in clean_options})!=len(options):
            _fail(index,"Option text must be distinct.")
        answer=str(q.get("correct_answer") or "").strip().lower()
        if answer not in KEYS[:len(options)]:
            _fail(index,"correct_answer must match a provided option ID.")
        blocks=q.get("explanation_json",[])
        if not isinstance(blocks,list) or len(blocks)>100 or any(not isinstance(b,dict) or b.get("type")!="text" or set(b)!={"type","content"} for b in blocks):
            _fail(index,"explanation_json must be a list of text blocks.")
        clean_exp=[{"type":"text","content":string(b.get("content"),"explanation",30000)} for b in blocks]
        result.append({**hierarchy,"question":stem,"question_type":"standard","content_json":{"text":stem},
            "options_json":clean_options,**{f"option_{o['id']}":o["text"] for o in clean_options},
            "correct_answer":answer,"explanation_json":clean_exp,"explanation":"\n".join(b["content"] for b in clean_exp) or None,
            "source":string(q.get("source"),"source",255,True),"asked_in":string(q.get("asked_in"),"asked_in",255,True)})
    return result


def _canonical_name(conn, table, name, parent_column=None, parent_id=None):
    cur=conn.cursor()
    try:
        sql=f"SELECT name FROM {table} WHERE LOWER(name)=LOWER(%s)"
        args=[name]
        if parent_column:
            sql+=f" AND {parent_column}=%s";args.append(parent_id)
        cur.execute(sql,tuple(args));matches=cur.fetchall()
        if len(matches)>1:
            raise HTTPException(status_code=409,detail=f"Ambiguous existing hierarchy name: {name}.")
        return matches[0][0] if matches else name
    finally:cur.close()


def import_bulk(conn, raw):
    rows=parse_bulk(raw)
    if not is_postgres(conn):
        raise HTTPException(status_code=400,detail="Bulk question import requires PostgreSQL.")
    cur=conn.cursor(dictionary=True)
    try:
        # Serializes this import path to prevent concurrent duplicate insertions.
        cur.execute("SELECT pg_advisory_xact_lock(18004291)")
        ids=[]
        for index,q in enumerate(rows,1):
            sid=get_or_create_subject(conn,_canonical_name(conn,"subjects",q["subject"]))
            ssid=get_or_create_sub_subject(conn,sid,_canonical_name(conn,"sub_subjects",q["sub_subject"],"subject_id",sid))
            tid=get_or_create_topic(conn,ssid,_canonical_name(conn,"topics",q["topic"],"sub_subject_id",ssid))
            stid=get_or_create_sub_topic(conn,tid,_canonical_name(conn,"sub_topics",q["sub_topic"],"topic_id",tid))
            cur.execute("""SELECT question_id,option_a,option_b,option_c,option_d,options_json,correct_answer,is_active
                FROM questions WHERE sub_topic_id=%s AND question_hash=%s""",(stid,hash_question(q["question"])))
            old=cur.fetchone()
            if old:
                if not old["is_active"] or not compatible(old,q):
                    raise HTTPException(status_code=409,detail=f"Bulk question {index} conflicts with an existing question; existing record was not modified.")
                qid=old["question_id"]
            else:
                qid=insert_question(conn,{**q,"subject_id":sid,"sub_subject_id":ssid,"topic_id":tid,"sub_topic_id":stid})
            if qid not in ids:ids.append(qid)
        return ids
    finally:cur.close()
