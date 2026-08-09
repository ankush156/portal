import mysql.connector
from mysql.connector import Error
from contextlib import contextmanager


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
            host="localhost",
            database="Questions",
            user="root",
            password="root",
            charset="utf8mb4",
            collation="utf8mb4_unicode_ci"
        )

        if not conn.is_connected():
            raise Error("Could not establish MySQL connection.")

        yield conn

    finally:
        if conn is not None and conn.is_connected():
            conn.close()