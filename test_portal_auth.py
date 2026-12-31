"""Offline authentication regression tests. No real accounts or network required."""
import base64
import json
import os
import unittest
from unittest.mock import MagicMock, patch
from urllib.error import HTTPError

from fastapi import HTTPException, Response
import auth
from database import portal_sessions as sessions
from routes.auth import set_session_cookie


class AuthTests(unittest.TestCase):
    def setUp(self):
        self.conn = MagicMock()
        self.cur = self.conn.cursor.return_value
        self.user = dict(id="provider", email="user@example.org", email_confirmed_at="today")
        self.sid = "85797a47-a492-473e-811c-c447b104da19"
        claims = json.dumps(dict(sub="provider", session_id=self.sid)).encode()
        self.token = "header." + base64.urlsafe_b64encode(claims).decode() + ".test"

    @patch.object(sessions, "is_postgres", return_value=True)
    def test_session_states(self, _):
        for sid, revoked, valid, expected in [
            (self.sid, False, True, "active"),
            ("new-device", False, True, "replaced"),
            (self.sid, True, True, "expired"),
            (self.sid, False, False, "expired"),
        ]:
            self.cur.fetchone.return_value = dict(sid=sid, revoked=revoked, valid=valid)
            self.assertEqual(sessions.login_status(self.conn, 1, self.sid), expected)

    @patch.object(sessions, "is_postgres", return_value=True)
    def test_older_device_rejected(self, _):
        self.cur.fetchone.side_effect = [{"created_at": 1}, {}, {"sid": "newer"}, None]
        with self.assertRaises(HTTPException) as error:
            sessions.activate(self.conn, 1, "provider", self.token)
        self.assertEqual(error.exception.detail, sessions.REPLACED)

    @patch.object(sessions, "is_postgres", return_value=True)
    def test_missing_optional_table(self, _):
        self.cur.fetchone.side_effect = [{"created_at": 1}, {}, None, {"sid": self.sid}]
        def execute(sql, *args):
            if "DELETE FROM study_mock_devices" in sql:
                raise RuntimeError("missing table")
        self.cur.execute.side_effect = execute
        with self.assertLogs(sessions.__name__, level="ERROR"):
            result = sessions.activate(self.conn, 1, "provider", self.token)
        self.assertEqual(result, (self.sid, None))
        self.cur.execute.assert_any_call("ROLLBACK TO SAVEPOINT restore_test")

    @patch.object(auth, "get_supabase_config", return_value=dict(supabaseUrl="https://example.org", supabaseAnonKey="test"))
    @patch("urllib.request.urlopen")
    def test_service_errors(self, request, _):
        for upstream, expected in [(401, 401), (429, 429), (500, 503), (503, 503)]:
            request.side_effect = HTTPError("", upstream, "", {}, None)
            with self.assertRaises(HTTPException) as error:
                auth.verify_supabase_token("test")
            self.assertEqual(error.exception.status_code, expected)
            request.side_effect.close()

    def test_identity_conflict(self):
        self.cur.fetchone.side_effect = [None, {"supabase_uid": "other"}]
        with self.assertRaises(HTTPException) as error:
            auth.get_or_create_user_from_supabase(self.conn, self.user)
        self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(self.cur.execute.call_count, 2)

    def test_username_taken(self):
        self.cur.fetchone.side_effect = [None, None, (1,)]
        with self.assertRaises(HTTPException) as error:
            auth.get_or_create_user_from_supabase(self.conn, self.user, "taken")
        self.assertEqual(error.exception.detail, "Choose a different username.")

    def test_confirmed_email_update(self):
        self.cur.fetchone.return_value = {"user_id": 2, "email": "old@example.org"}
        result = auth.get_or_create_user_from_supabase(self.conn, self.user)
        self.assertEqual(result["email"], self.user["email"])

    @patch.dict(os.environ, SESSION_SECRET="offline-test-secret")
    def test_cookie(self):
        auth._get_serializer.cache_clear()
        self.addCleanup(auth._get_serializer.cache_clear)
        token = auth.create_session_token({"user_id": 2}, self.sid)
        self.assertEqual(auth.decode_session_token(token)["sid"], self.sid)
        request = MagicMock()
        request.url.scheme = "https"
        response = Response()
        set_session_cookie(response, request, token)
        for flag in ("HttpOnly", "Secure", "SameSite=lax"):
            self.assertIn(flag, response.headers["set-cookie"])


class PortalAccessTests(unittest.TestCase):
    @patch.dict(os.environ, PORTAL_ADMIN_USER_IDS="12", PORTAL_MODERATOR_USER_IDS="15, 18")
    def test_roles(self):
        for uid, role in [(12, "admin"), (18, "moderator"), (1, "student")]:
            with patch.object(auth, "get_current_user", return_value={"user_id": uid}) as get_user:
                self.assertEqual(auth.portal_role(get_user(None)), role)
                for guard, allowed in [(auth.require_admin, role == "admin"),
                                       (auth.require_moderator, role != "student")]:
                    if allowed:
                        self.assertEqual(guard(None)["user_id"], uid)
                    else:
                        with self.assertRaises(HTTPException) as failure:
                            guard(None)
                        self.assertEqual(failure.exception.status_code, 403)

    @patch("routes.practice.get_db_connection")
    def test_mismatched_practice_submission(self, connection):
        from routes.practice import submit_practice
        from schemas.practice import SubmitPracticeRequest
        conn = connection.return_value.__enter__.return_value
        cursor = conn.cursor.return_value
        payload = SubmitPracticeRequest(sessionId="one", answers=[
            dict(questionId="q", selectedAnswer="a", timeSpentSeconds=10)])
        for session, status in [(None,404), ((1,),409)]:
            cursor.fetchone.return_value = session
            cursor.fetchall.return_value = [("different","a")]
            with self.assertRaises(HTTPException) as error:
                submit_practice(payload, {"user_id":1})
            self.assertEqual(error.exception.status_code, status)
            conn.commit.assert_not_called()

    @patch("routes.questions.get_db_connection")
    def test_delete_and_resolution_share_commit(self, connection):
        from routes.questions import delete_question_route
        conn = connection.return_value.__enter__.return_value
        cursor = conn.cursor.return_value
        cursor.execute.side_effect = [None, RuntimeError("report update failed")]
        with self.assertRaises(RuntimeError):
            delete_question_route("q", {"user_id":12})
        conn.commit.assert_not_called()
        cursor.execute.side_effect = None
        with self.assertLogs("portal.audit", level="WARNING"):
            delete_question_route("q", {"user_id":12})
        conn.commit.assert_called_once()
