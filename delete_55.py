import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from database.database import get_db_connection

def main():
    with get_db_connection() as conn:
        cursor = conn.cursor()
        
        # Find the last 55 questions
        cursor.execute("SELECT question_id FROM questions ORDER BY created_at DESC LIMIT 55")
        rows = cursor.fetchall()
        question_ids = [row[0] for row in rows]
        
        if not question_ids:
            print("No questions found to delete.")
            return
            
        print(f"Found {len(question_ids)} questions to delete.")
        format_strings = ','.join(['%s'] * len(question_ids))
        
        # Find associated mock tests before we delete the relations
        cursor.execute(f"SELECT DISTINCT mock_test_id FROM mock_test_questions WHERE question_id IN ({format_strings})", tuple(question_ids))
        mock_test_ids = [row[0] for row in cursor.fetchall()]
        
        # Delete dependent rows
        tables = [
            "mock_test_questions",
            "test_questions",
            "test_attempt_answers",
            "question_bookmarks",
            "practice_session_questions",
            "practice_answers",
            "reported_questions"
        ]
        
        for table in tables:
            cursor.execute(f"DELETE FROM {table} WHERE question_id IN ({format_strings})", tuple(question_ids))
            if cursor.rowcount > 0:
                print(f"Deleted {cursor.rowcount} rows from {table}")
            
        # Delete the questions themselves
        cursor.execute(f"DELETE FROM questions WHERE question_id IN ({format_strings})", tuple(question_ids))
        print(f"Deleted {cursor.rowcount} rows from questions")
        
        # Clean up any empty mock tests
        if mock_test_ids:
            mock_test_format = ','.join(['%s'] * len(mock_test_ids))
            
            cursor.execute(f"SELECT mock_test_id FROM mock_test_questions WHERE mock_test_id IN ({mock_test_format})", tuple(mock_test_ids))
            still_used = set(row[0] for row in cursor.fetchall())
            
            to_delete_mocks = [mid for mid in mock_test_ids if mid not in still_used]
            if to_delete_mocks:
                tdm_format = ','.join(['%s'] * len(to_delete_mocks))
                
                # Tests associated with the mock tests
                cursor.execute(f"SELECT test_id FROM tests WHERE mock_test_id IN ({tdm_format})", tuple(to_delete_mocks))
                test_ids = [row[0] for row in cursor.fetchall()]
                if test_ids:
                    tid_format = ','.join(['%s'] * len(test_ids))
                    cursor.execute(f"DELETE FROM test_attempt_answers WHERE attempt_id IN (SELECT attempt_id FROM test_attempts WHERE test_id IN ({tid_format}))", tuple(test_ids))
                    cursor.execute(f"DELETE FROM test_attempts WHERE test_id IN ({tid_format})", tuple(test_ids))
                    cursor.execute(f"DELETE FROM test_questions WHERE test_id IN ({tid_format})", tuple(test_ids))
                    cursor.execute(f"DELETE FROM tests WHERE test_id IN ({tid_format})", tuple(test_ids))
                    print(f"Deleted {len(test_ids)} associated tests.")
                    
                cursor.execute(f"DELETE FROM mock_tests WHERE mock_test_id IN ({tdm_format})", tuple(to_delete_mocks))
                print(f"Deleted {cursor.rowcount} empty mock tests.")
                
        conn.commit()
        print("Commit successful.")

if __name__ == '__main__':
    main()
