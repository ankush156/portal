import os
import sys

# Ensure the app directory is in the python path
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from database.database import get_db_connection

def migrate():
    print("Running migration to add test_id to question_bookmarks...")
    with get_db_connection() as conn:
        cursor = conn.cursor()
        try:
            cursor.execute("ALTER TABLE question_bookmarks ADD COLUMN test_id CHAR(36) NULL;")
            print("Added test_id column.")
        except Exception as e:
            print(f"Error adding column (maybe it exists?): {e}")

        try:
            cursor.execute("ALTER TABLE question_bookmarks ADD CONSTRAINT fk_bookmark_test FOREIGN KEY (test_id) REFERENCES tests(test_id);")
            print("Added foreign key constraint.")
        except Exception as e:
            print(f"Error adding FK (maybe it exists?): {e}")

        conn.commit()
        cursor.close()

if __name__ == "__main__":
    migrate()
