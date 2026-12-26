"""Private per-member structural block templates; never store a mock attempt or raw answer snapshot."""
import json
import uuid
from fastapi import HTTPException
from database.companion_mock import authorize_config
from database.companion import get_segment_with_plan

def _decode(row):
    value=row['template'] if isinstance(row['template'],dict) else json.loads(row['template'])
    return dict(value,id=str(row['template_id']).strip())

def list_templates(conn,plan_id,uid):
    c=conn.cursor(dictionary=True)
    try:
        c.execute('SELECT template_id,template FROM study_block_templates WHERE plan_id=%s AND user_id=%s ORDER BY updated_at DESC,template_id',(plan_id,uid))
        return [_decode(row) for row in c.fetchall()]
    finally:c.close()

def get_template(conn,plan_id,uid,template_id):
    c=conn.cursor(dictionary=True)
    try:
        c.execute('SELECT template_id,template FROM study_block_templates WHERE plan_id=%s AND user_id=%s AND template_id=%s',(plan_id,uid,template_id))
        row=c.fetchone()
        if not row:raise HTTPException(status_code=404,detail='Template not found.')
        return _decode(row)
    finally:c.close()

def save_template(conn,plan_id,uid,template,template_id=None):
    old=get_template(conn,plan_id,uid,template_id or template.get('source_template_id')) if template_id or template.get('source_template_id') else None
    old_rows={r['uid']:r for r in (old or {}).get('rows',[])}
    rows=template['rows'];ids={r['uid'] for r in rows}
    if len(ids)!=len(rows) or not 1<=sum(r['len'] for r in rows)<=1440:
        raise HTTPException(status_code=400,detail='Template activities must have unique IDs and fit within one day.')
    by_uid={r['uid']:r for r in rows};clean=[]
    for row in rows:
        item=dict(row);prev=old_rows.get(row.get('source_template_row_uid') or row['uid'])
        if not prev and row.get('source_segment_id'):
            candidate=get_segment_with_plan(conn,row['source_segment_id'])
            if not candidate or str(candidate['plan_id']).strip()!=str(plan_id).strip():raise HTTPException(status_code=403,detail='Template source activity is unavailable.')
            prev=candidate
        item.pop('source_segment_id',None);item.pop('source_template_row_uid',None)
        if row.get('linked_uid') and (row['mode']!='analysis' or by_uid.get(row['linked_uid'],{}).get('mode')!='mock'):
            raise HTTPException(status_code=400,detail='Template analysis must link to a mock activity.')
        if row['mode']=='mock':
            item['question_config']=authorize_config(conn,uid,row.get('mock_test_id'),row.get('question_config'),prev)
        else:item.update(mock_test_id=None,question_config=None)
        clean.append(item)
    value=dict(template,rows=clean);value.pop('id',None);value.pop('source_template_id',None)
    c=conn.cursor()
    try:
        if template_id:
            c.execute('UPDATE study_block_templates SET title=%s,template=%s::jsonb,updated_at=CURRENT_TIMESTAMP WHERE template_id=%s AND plan_id=%s AND user_id=%s',(value['title'],json.dumps(value),template_id,plan_id,uid))
        else:
            template_id=str(uuid.uuid4())
            c.execute('INSERT INTO study_block_templates(template_id,plan_id,user_id,title,template) VALUES(%s,%s,%s,%s,%s::jsonb)',(template_id,plan_id,uid,value['title'],json.dumps(value)))
        return dict(value,id=template_id)
    finally:c.close()

def delete_template(conn,plan_id,uid,template_id):
    get_template(conn,plan_id,uid,template_id)
    c=conn.cursor()
    try:c.execute('DELETE FROM study_block_templates WHERE template_id=%s AND plan_id=%s AND user_id=%s',(template_id,plan_id,uid))
    finally:c.close()
