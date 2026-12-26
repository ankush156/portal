"""Fail closed before startup if a staging service is pointed at a different project."""
from pathlib import Path
from urllib.parse import urlparse, unquote, parse_qs
import os
import re

from database.database import get_db_connection, is_postgres


def validate_staging_environment(environ=None):
    env = os.environ if environ is None else environ
    ref = env.get("PORTAL_STAGING_PROJECT_REF", "").strip()
    apply = env.get("APPLY_COMPANION_MIGRATION", "").strip() == "1"
    if not ref and not apply:
        return False
    if not re.fullmatch("[a-z0-9]{20}", ref) or ref == "gvlpyzbvkyuyvnxmtynl":
        raise RuntimeError("Staging requires an explicit, non-production Supabase project.")
    target = urlparse(env.get("DATABASE_URL", "").strip())
    direct = target.hostname == f"db.{ref}.supabase.co"
    pooled = bool(target.hostname and target.hostname.endswith(".pooler.supabase.com")
                  and unquote(target.username or "") == f"postgres.{ref}")
    if (target.scheme not in ("postgresql", "postgres") or not (direct or pooled)
            or target.path != "/postgres" or not target.password
            or any(k in parse_qs(target.query) for k in ("host","hostaddr","user","dbname","service"))):
        raise RuntimeError("DATABASE_URL must connect only to the configured staging project.")
    if env.get("SUPABASE_URL","").rstrip("/") != f"https://{ref}.supabase.co":
        raise RuntimeError("SUPABASE_URL must reference the same staging project.")
    key = env.get("SUPABASE_ANON_KEY", "").strip()
    if not key or key.startswith("REPLACE_"):
        raise RuntimeError("A staging Supabase public anon/publishable key is required.")
    if env.get("SKIP_DB_INIT","").strip()=="1" and apply:
        raise RuntimeError("Staging migration requires the baseline schema initializer.")
    return apply


def apply_staging_migration():
    if not validate_staging_environment():
        return
    paths = sorted((Path(__file__).resolve().parent / "migrations").glob("[0-9][0-9][0-9]_*.sql"))
    with get_db_connection() as conn:
        if not is_postgres(conn):
            raise RuntimeError("Staging migration requires PostgreSQL.")
        cursor = conn.cursor()
        try:
            for path in paths:
                cursor.execute(path.read_text(encoding="utf-8"))
            cursor.execute("SELECT to_regclass('public.study_segment_mock_runs'),to_regclass('public.study_block_templates')")
            if not all(cursor.fetchone()):
                raise RuntimeError("Staging migration did not produce the required tables.")
            conn.commit()
        finally:
            cursor.close()
