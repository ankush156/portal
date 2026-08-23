import mysql.connector
from mysql.connector import Error
from contextlib import contextmanager
import os


@contextmanager
def get_db_connection():
    """
    Creates a MySQL database connection.

    The connection is automatically closed when
    the 'with' block finishes.
    """

    conn = None

    try:
        conn = mysql.connector.connect(
            host=os.getenv("DB_HOST", "localhost"),
            database=os.getenv("DB_NAME", "Questions"),
            user=os.getenv("DB_USER", "root"),
            password=os.getenv("DB_PASSWORD", "root"),
            charset="utf8mb4",
            collation="utf8mb4_unicode_ci"
        )

        if not conn.is_connected():
            raise Error("Could not establish MySQL connection.")

        yield conn

    except Exception:
        # Roll back any uncommitted transaction before closing so a
        # mid-route failure never leaves the DB in a dirty state.
        if conn is not None and conn.is_connected():
            try:
                conn.rollback()
            except Exception:
                pass
        raise
    finally:
        if conn is not None and conn.is_connected():
            conn.close()