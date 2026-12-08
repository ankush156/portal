from contextlib import contextmanager
import os

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass


class PgConnectionWrapper:
    """
    Thin wrapper around a psycopg2 connection so existing code calling
    conn.cursor(dictionary=True) works identically to mysql-connector.
    """

    def __init__(self, raw_conn):
        self._conn = raw_conn
        self.is_postgres = True

    def cursor(self, dictionary=False):
        if dictionary:
            from psycopg2.extras import RealDictCursor
            return self._conn.cursor(cursor_factory=RealDictCursor)
        return self._conn.cursor()

    def commit(self):
        return self._conn.commit()

    def rollback(self):
        return self._conn.rollback()

    def close(self):
        return self._conn.close()

    def __getattr__(self, name):
        return getattr(self._conn, name)


def is_postgres(conn) -> bool:
    """Returns True when the active connection is PostgreSQL/Supabase."""
    return getattr(conn, "is_postgres", False)


@contextmanager
def get_db_connection():
    """
    Creates a database connection (PostgreSQL/Supabase when DATABASE_URL is
    set, otherwise local MySQL). Automatically rolls back on error and closes
    when the 'with' block finishes.
    """
    database_url = os.getenv("DATABASE_URL", "").strip()

    if database_url:
        import psycopg2

        # Supabase requires SSL; append sslmode=require if not specified
        if "sslmode=" not in database_url and "localhost" not in database_url and "127.0.0.1" not in database_url:
            sep = "&" if "?" in database_url else "?"
            database_url = f"{database_url}{sep}sslmode=require"

        raw_conn = None
        try:
            raw_conn = psycopg2.connect(database_url)
            conn = PgConnectionWrapper(raw_conn)
            yield conn
        except Exception:
            if raw_conn is not None and not raw_conn.closed:
                try:
                    raw_conn.rollback()
                except Exception:
                    pass
            raise
        finally:
            if raw_conn is not None and not raw_conn.closed:
                raw_conn.close()
        return

    import mysql.connector
    from mysql.connector import Error

    conn = None
    try:
        conn = mysql.connector.connect(
            host=os.getenv("DB_HOST", "localhost"),
            port=int(os.getenv("DB_PORT", 3306)),
            database=os.getenv("DB_NAME", "Questions"),
            user=os.getenv("DB_USER", "root"),
            password=os.getenv("DB_PASSWORD", "root"),
            charset="utf8mb4",
            collation="utf8mb4_unicode_ci",
        )

        if not conn.is_connected():
            raise Error("Could not establish MySQL connection.")

        yield conn

    except Exception:
        if conn is not None and conn.is_connected():
            try:
                conn.rollback()
            except Exception:
                pass
        raise
    finally:
        if conn is not None and conn.is_connected():
            conn.close()
