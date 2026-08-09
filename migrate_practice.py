import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from database.database import get_db_connection

def migrate():
    print("Creating practice tables...")
    with get_db_connection() as conn:
        cursor = conn.cursor()

        cursor.execute("""
            CREATE TABLE IF NOT EXISTS practice_sessions (
                session_id CHAR(36) PRIMARY KEY,
                user_id INT NOT NULL,
                subject_id INT NULL,
                sub_subject_id INT NULL,
                topic_id INT NULL,
                sub_topic_id INT NULL,
                started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                ended_at TIMESTAMP NULL,
                
                FOREIGN KEY (user_id) REFERENCES users(user_id)
            )
        """)
        
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS practice_session_questions (
                session_id CHAR(36) NOT NULL,
                question_id CHAR(36) NOT NULL,
                added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                
                PRIMARY KEY (session_id, question_id),
                FOREIGN KEY (session_id) REFERENCES practice_sessions(session_id),
                FOREIGN KEY (question_id) REFERENCES questions(question_id)
            )
        """)
        
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS practice_answers (
                session_id CHAR(36) NOT NULL,
                question_id CHAR(36) NOT NULL,
                selected_answer CHAR(1) NULL,
                is_correct BOOLEAN NULL,
                time_spent_seconds INT DEFAULT 0,
                
                PRIMARY KEY (session_id, question_id),
                FOREIGN KEY (session_id) REFERENCES practice_sessions(session_id),
                FOREIGN KEY (question_id) REFERENCES questions(question_id)
            )
        """)
        
        conn.commit()
        cursor.close()
        print("Practice tables created successfully.")

if __name__ == "__main__":
    migrate()
