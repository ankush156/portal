from contextlib import contextmanager
import os
import threading

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

try:
    import psycopg2
    from psycopg2 import extensions as pg_extensions
    from psycopg2.extras import RealDictCursor
    from psycopg2.pool import ThreadedConnectionPool
except ImportError:
    psycopg2 = None
    pg_extensions = None
    RealDictCursor = None
    ThreadedConnectionPool = None

_PG_POOL = None
_MYSQL_POOL = None
_POOL_LOCK = threading.Lock()


def _resolve_pg_dsn() -> str:
    database_url = os.getenv("DATABASE_URL", "").strip()
    if database_url and "sslmode=" not in database_url and "localhost" not in database_url and "127.0.0.1" not in database_url:
        sep = "&" if "?" in database_url else "?"
        database_url = f"{database_url}{sep}sslmode=require"
    return database_url


def _get_pg_pool():
    global _PG_POOL
    if _PG_POOL is not None:
        return _PG_POOL
    with _POOL_LOCK:
        if _PG_POOL is None:
            dsn = _resolve_pg_dsn()
            if not dsn or psycopg2 is None:
                return None
            _PG_POOL = ThreadedConnectionPool(minconn=2, maxconn=20, dsn=dsn)
        return _PG_POOL


def _get_mysql_pool():
    global _MYSQL_POOL
    if _MYSQL_POOL is not None:
        return _MYSQL_POOL
    with _POOL_LOCK:
        if _MYSQL_POOL is None:
            from mysql.connector import pooling

            _MYSQL_POOL = pooling.MySQLConnectionPool(
                pool_name="portal_mysql_pool",
                pool_size=10,
                pool_reset_session=True,
                host=os.getenv("DB_HOST", "localhost"),
                port=int(os.getenv("DB_PORT", 3306)),
                database=os.getenv("DB_NAME", "Questions"),
                user=os.getenv("DB_USER", "root"),
                password=os.getenv("DB_PASSWORD", "root"),
                charset="utf8mb4",
                collation="utf8mb4_unicode_ci",
            )
        return _MYSQL_POOL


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
            return self._conn.cursor(cursor_factory=RealDictCursor)
        return self._conn.cursor()

    def commit(self):
        return self._conn.commit()

    def rollback(self):
        return self._conn.rollback()

    def close(self):
        # Connection lifecycle is managed by get_db_connection() pool return.
        return None

    def __getattr__(self, name):
        return getattr(self._conn, name)


def is_postgres(conn) -> bool:
    """Returns True when the active connection is PostgreSQL/Supabase."""
    return getattr(conn, "is_postgres", False)


def bulk_execute_values(conn, cursor, pg_sql: str, mysql_sql: str, rows: list[tuple]) -> None:
    """
    Executes a multi-row insert/upsert in minimal round-trips:
    uses psycopg2.extras.execute_values on PostgreSQL and executemany on MySQL.
    """
    if not rows:
        return
    if is_postgres(conn):
        from psycopg2.extras import execute_values

        execute_values(cursor, pg_sql, rows, page_size=200)
    else:
        cursor.executemany(mysql_sql, rows)


@contextmanager
def get_db_connection():
    """
    Borrows a pooled database connection (PostgreSQL/Supabase when DATABASE_URL is
    set, otherwise local MySQL). Automatically rolls back uncommitted/failed work
    and returns the connection to the pool when the 'with' block finishes.
    """
    database_url = os.getenv("DATABASE_URL", "").strip()

    if database_url:
        pool = _get_pg_pool()
        raw_conn = pool.getconn()
        discard = False
        try:
            if raw_conn.closed:
                pool.putconn(raw_conn, close=True)
                raw_conn = pool.getconn()
            conn = PgConnectionWrapper(raw_conn)
            yield conn
        except Exception:
            if raw_conn is not None and not raw_conn.closed:
                try:
                    raw_conn.rollback()
                except Exception:
                    discard = True
            else:
                discard = True
            raise
        finally:
            if raw_conn is not None:
                if raw_conn.closed or discard:
                    try:
                        pool.putconn(raw_conn, close=True)
                    except Exception:
                        pass
                else:
                    try:
                        if (
                            pg_extensions is not None
                            and raw_conn.info.transaction_status != pg_extensions.TRANSACTION_STATUS_IDLE
                        ):
                            raw_conn.rollback()
                        pool.putconn(raw_conn)
                    except Exception:
                        try:
                            pool.putconn(raw_conn, close=True)
                        except Exception:
                            pass
        return

    from mysql.connector import Error

    pool = _get_mysql_pool()
    conn = None
    try:
        conn = pool.get_connection()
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
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass
