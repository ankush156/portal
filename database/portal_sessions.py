"""The cookie identifies a login. Supabase verifies its source token before activation."""
import base64
import json
import logging
import uuid
from fastapi import HTTPException
from database.database import is_postgres

REPLACED = "This account was signed in on another device. Please sign in again."


def activate(conn, uid, verified_id, token):
    try:
        encoded = token.split('.')[1]
        claims = json.loads(base64.urlsafe_b64decode(encoded + '=' * (-len(encoded) % 4)))
        sid = str(uuid.UUID(claims['session_id']))
        if claims['sub'] != verified_id:
            raise ValueError
    except (KeyError, IndexError, TypeError, ValueError):
        raise HTTPException(401, "Please sign in again.")
    if not is_postgres(conn):
        return sid, None
    cur = conn.cursor(dictionary=True)
    # Use the provider's original sign-in time, never the time of token refresh.
    cur.execute("""SELECT created_at FROM auth.sessions
        WHERE id=%s AND user_id=%s AND (not_after IS NULL OR not_after>now())""", (sid,verified_id))
    session = cur.fetchone()
    if not session:
        raise HTTPException(401, "Your session expired. Please sign in again.")
    cur.execute("SELECT user_id FROM users WHERE user_id=%s FOR UPDATE", (uid,))
    cur.fetchone()
    cur.execute("SELECT sid FROM portal_active_login WHERE user_id=%s FOR UPDATE",(uid,))
    prior = cur.fetchone()
    cur.execute("""INSERT INTO portal_active_login AS a(user_id,sid,issued) VALUES (%s,%s,%s)
        ON CONFLICT(user_id) DO UPDATE SET sid=excluded.sid,issued=excluded.issued,revoked=false
        WHERE a.issued<excluded.issued OR (a.sid=excluded.sid AND NOT a.revoked)
        RETURNING sid""",(uid,sid,session['created_at']))
    if not cur.fetchone():
        raise HTTPException(401, REPLACED)
    resume = None
    if not prior or prior['sid'] != sid:
        cur.execute("SAVEPOINT restore_test")
        try:
            cur.execute("""DELETE FROM study_mock_devices d USING study_segment_mock_runs r
                WHERE r.user_id=%s AND d.run_id=r.run_id AND r.run_status='in_progress'""",(uid,))
            cur.execute("""UPDATE pyq_sessions SET lease_until=now(), device=''
                WHERE user_id=%s AND submitted IS NULL AND deadline>now()""",(uid,))
            cur.execute("""SELECT path FROM (
                SELECT '/tests/'||id AS path,started AS stamp FROM pyq_sessions
                  WHERE user_id=%s AND submitted IS NULL AND deadline>now()
                UNION ALL SELECT '/tests/'||test_id,updated_at FROM study_segment_mock_runs
                  WHERE user_id=%s AND run_status='in_progress' AND expires_at>now()
                UNION ALL SELECT checkpoint->>'path', saved_at FROM portal_active_login
                  WHERE user_id=%s AND checkpoint IS NOT NULL AND saved_at>now()-interval '24 hours'
                ) AS candidates ORDER BY stamp DESC NULLS LAST LIMIT 1""",(uid,uid,uid))
            match=cur.fetchone()
            if match:
                resume=match['path']
        except Exception:
            cur.execute("ROLLBACK TO SAVEPOINT restore_test")
            logging.getLogger(__name__).exception("Could not restore ongoing test for user %s", uid)
        finally:
            cur.execute("RELEASE SAVEPOINT restore_test")
    cur.close()
    return sid,resume


def login_status(conn, uid, sid):
    if not is_postgres(conn):
        return "active"
    cur = conn.cursor(dictionary=True)
    try:
        cur.execute("""
            SELECT a.sid, a.revoked, s.id IS NOT NULL AS valid
            FROM portal_active_login a
            JOIN users u ON u.user_id = a.user_id
            LEFT JOIN auth.sessions s ON s.id = %s::uuid AND s.id::text = a.sid AND s.user_id::text = u.supabase_uid
                AND (s.not_after IS NULL OR s.not_after > now())
            WHERE a.user_id = %s
        """, (sid, uid))
        row = cur.fetchone()
        if row and row["sid"] != sid:
            return "replaced"
        if not row or row["revoked"] or not row["valid"]:
            return "expired"
        return "active"
    finally:
        cur.close()
