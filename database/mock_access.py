"""Collection authorization. Serialize permission changes on the collection row."""
import hashlib
import secrets
from fastapi import HTTPException


def one(c, sql, args=()):
    c.execute(sql,args)
    return c.fetchone()


def require(condition, message="Access denied.", code=403):
    if not condition:
        raise HTTPException(code,message)


def collections(c, uid):
    c.execute("""SELECT c.id,c.owner_id,u.username,u.name,s.name AS subject_name,
        CASE WHEN c.owner_id=%s THEN 'owner' ELSE m.role END AS role
        FROM mock_collections c JOIN users u ON u.user_id=c.owner_id
        JOIN subjects s ON s.subject_id=c.subject_id
        LEFT JOIN mock_collection_members m ON m.collection_id=c.id AND m.user_id=%s
        WHERE c.active AND (c.owner_id=%s OR m.role IN ('admin','member'))
        ORDER BY (c.owner_id=%s) DESC,s.name,u.username""",(uid,uid,uid,uid))
    return c.fetchall()


def access(c,cid,uid,manage=False,lock=True):
    row=one(c,"SELECT * FROM mock_collections WHERE id=%s AND active"+(" FOR UPDATE" if lock else ""),(cid,))
    require(row,"Collection unavailable.",404)
    member=one(c,"SELECT role FROM mock_collection_members WHERE collection_id=%s AND user_id=%s",(cid,uid))
    role='owner' if row['owner_id']==uid else (member or {}).get('role')
    require(role in ('owner','admin') or (not manage and role=='member'))
    return dict(row,role=role)


def check_mock(c,mid,uid,manage=False):
    m=one(c,"SELECT collection_id FROM mock_tests WHERE mock_test_id=%s AND is_active",(mid,))
    require(m,"Mock unavailable.",404)
    row=access(c,m['collection_id'],uid,manage)
    require(one(c,"SELECT 1 FROM mock_tests WHERE mock_test_id=%s AND is_active",(mid,)),"Mock unavailable.",404)
    return row


def details(c,cid,uid):
    row=access(c,cid,uid,lock=False)
    c.execute("""SELECT u.user_id,u.username,u.name,
        CASE WHEN u.user_id=%s THEN 'owner' ELSE m.role END role
        FROM users u LEFT JOIN mock_collection_members m ON m.user_id=u.user_id AND m.collection_id=%s
        WHERE u.user_id=%s OR m.role IN ('admin','member') ORDER BY (u.user_id=%s) DESC,m.role,u.username""",
        (row['owner_id'],cid,row['owner_id'],row['owner_id']))
    result=dict(role=row['role'],me=uid,members=c.fetchall(),requests=[],links=[])
    if row['role']!='member':
        c.execute("""SELECT u.user_id,u.username,u.name FROM mock_collection_requests r JOIN users u USING(user_id)
                     WHERE collection_id=%s ORDER BY requested_at""",(cid,))
        result['requests']=c.fetchall()
        c.execute("""SELECT kind,expires_at FROM mock_collection_invites
                     WHERE collection_id=%s AND expires_at>clock_timestamp()""",(cid,))
        result['links']=c.fetchall()
    return result


def assign(c,cid,user,role):
    c.execute("""INSERT INTO mock_collection_members(collection_id,user_id,role) VALUES(%s,%s,%s)
        ON CONFLICT(collection_id,user_id) DO UPDATE SET role=excluded.role,changed_at=clock_timestamp()""",(cid,user,role))
    c.execute("DELETE FROM mock_collection_requests WHERE collection_id=%s AND user_id=%s",(cid,user))


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def change(c,cid,uid,body):
    action=body.get('action')
    row=access(c,cid,uid,action!='leave')
    owner=row['role']=='owner'
    if action=='delete':
        require(owner)
        c.execute("UPDATE mock_collections SET active=false WHERE id=%s",(cid,))
        c.execute("UPDATE mock_tests SET is_active=false WHERE collection_id=%s",(cid,))
        c.execute("DELETE FROM mock_collection_invites WHERE collection_id=%s",(cid,))
        return {}
    if action in ('generate','revoke'):
        kind=body.get('kind')
        require(kind in ('direct','approval'),"Invalid link type.",400)
        c.execute("DELETE FROM mock_collection_invites WHERE collection_id=%s AND kind=%s",(cid,kind))
        if action=='generate':
            token=secrets.token_urlsafe(32)
            link=one(c,"""INSERT INTO mock_collection_invites(collection_id,kind,created_by,token_hash,issued_at,expires_at)
                        VALUES(%s,%s,%s,%s,statement_timestamp(),statement_timestamp()+interval '12 hours')
                        RETURNING expires_at""",(cid,kind,uid,digest(token)))
            return dict(link,token=token)
        return {}
    user=body.get('user_id')
    if action=='add':
        username=str(body.get('username','')).strip().lstrip('@')
        found=one(c,"SELECT user_id FROM users WHERE lower(username)=lower(%s) AND username<>''",(username,))
        require(found,"Username not found.",404)
        user=found['user_id']
    if action=='leave':
        user=uid
    require(type(user) is int and user!=row['owner_id'] and (user!=uid or action=='leave'))
    current=one(c,"SELECT role FROM mock_collection_members WHERE collection_id=%s AND user_id=%s",(cid,user))
    role=(current or {}).get('role')
    if action in ('approve','reject'):
        require(one(c,"DELETE FROM mock_collection_requests WHERE collection_id=%s AND user_id=%s RETURNING user_id",(cid,user)),"Request no longer pending.",409)
        if action=='reject':
            return {}
    if action in ('add','approve'):
        require(role not in ('admin','member'),"Already a collaborator.",409)
        assign(c,cid,user,'member')
    elif action in ('admin','member'):
        require(owner and role in ('admin','member'))
        assign(c,cid,user,action)
    elif action in ('remove','leave'):
        require(role=='member' or (role=='admin' and (owner or user==uid)))
        assign(c,cid,user,'left' if action=='leave' else 'removed')
    else:
        raise HTTPException(400,"Unknown action.")
    return {}


def invite(c,uid,token,accept):
    key=digest(token)
    bad="This link has expired or been revoked."
    link=one(c,"SELECT collection_id FROM mock_collection_invites WHERE token_hash=%s",(key,))
    require(link,bad,410)
    cid=link['collection_id']
    row=one(c,"""SELECT s.name subject_name,u.username,c.owner_id FROM mock_collections c
        JOIN subjects s USING(subject_id) JOIN users u ON u.user_id=c.owner_id
        WHERE c.id=%s AND c.active FOR UPDATE OF c""",(cid,))
    link=one(c,"SELECT * FROM mock_collection_invites WHERE token_hash=%s AND expires_at>clock_timestamp()",(key,))
    require(row and link,bad,410)
    member=one(c,"SELECT * FROM mock_collection_members WHERE collection_id=%s AND user_id=%s",(cid,uid))
    joined=row['owner_id']==uid or (member and member['role'] in ('admin','member'))
    if member and member['role']=='removed':
        require(link['issued_at']>member['changed_at'],"Ask the owner for a new invitation.")
    status='joined' if joined else link['kind']
    if accept and not joined:
        if status=='direct':
            assign(c,cid,uid,'member')
            status='joined'
        else:
            c.execute("INSERT INTO mock_collection_requests(collection_id,user_id) VALUES(%s,%s) ON CONFLICT DO NOTHING",(cid,uid))
            status='pending'
    return dict(row,id=cid,status=status)


def guard_test(conn,tid,uid,mode):
    c=conn.cursor(dictionary=True)
    try:
        t=one(c,"SELECT * FROM tests WHERE test_id=%s AND mock_test_id IS NOT NULL"+(" FOR UPDATE" if mode in ('begin','submit') else ""),(tid,))
        if not t:
            return
        history=one(c,"SELECT 1 FROM test_attempts WHERE test_id=%s AND user_id=%s LIMIT 1",(tid,uid))
        if mode=='read' and t['mock_in_progress'] and t['mock_runner_id']==uid:
            return True
        if mode=='read' and history:
            return bool(one(c,"""SELECT 1 FROM mock_tests mt JOIN mock_collections mc ON mc.id=mt.collection_id
                WHERE mt.mock_test_id=%s AND mt.is_active AND mc.active AND (mc.owner_id=%s OR EXISTS
                (SELECT FROM mock_collection_members WHERE collection_id=mc.id AND user_id=%s
                AND role IN ('member','admin')))""",(t['mock_test_id'],uid,uid)))
        require(t['mock_runner_id'] in (None,uid),"Test unavailable.")
        if t['mock_runner_id'] is None and not history:
            # Before sharing, only the uploader could create mock test sessions.
            require(one(c,"SELECT 1 FROM mock_tests WHERE mock_test_id=%s AND user_id=%s",(t['mock_test_id'],uid)),"Test unavailable.")
        if not (t['mock_in_progress'] and t['mock_runner_id']==uid):
            check_mock(c,t['mock_test_id'],uid)
        if mode in ('begin','submit'):
            c.execute("UPDATE tests SET mock_runner_id=%s,mock_in_progress=%s WHERE test_id=%s",(uid,mode=='begin',tid))
    finally:
        c.close()
