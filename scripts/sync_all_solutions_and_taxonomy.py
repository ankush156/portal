import mysql.connector
import json
import re
import html
import time

def clean_html_explanation(html_str):
    if not html_str:
        return []
    if "&" in html_str:
        html_str = html.unescape(html_str)
        if "&lt;" in html_str or "&amp;" in html_str:
            html_str = html.unescape(html_str)
    html_str = re.sub(r'(src=["\'])//', r'\1https://', html_str)
    return [{
        "type": "html",
        "content": html_str.strip()
    }]

ans_map = {'1': 'a', '2': 'b', '3': 'c', '4': 'd'}

def run_sync():
    conn = mysql.connector.connect(host='localhost', user='root', password='root', database='Questions')
    cur = conn.cursor(dictionary=True)

    print("Fetching all rows from pyq_solutions_html...")
    cur.execute("SELECT * FROM pyq_solutions_html")
    rows = cur.fetchall()
    total = len(rows)
    print(f"Total rows to process: {total}")

    insert_sol_sql = """
        INSERT INTO pyq_solutions (
            question_id, test_id, correct_answer, explanation_json, explanation_json_hi,
            stats_json, tags_json, global_concept, pos_marks, neg_marks
        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON DUPLICATE KEY UPDATE
            correct_answer = VALUES(correct_answer),
            explanation_json = VALUES(explanation_json),
            explanation_json_hi = VALUES(explanation_json_hi),
            stats_json = VALUES(stats_json),
            tags_json = VALUES(tags_json),
            global_concept = VALUES(global_concept),
            pos_marks = VALUES(pos_marks),
            neg_marks = VALUES(neg_marks)
    """

    update_q_sql = """
        UPDATE pyq_questions
        SET topic_id = %s,
            topic_name = %s
        WHERE question_id = %s
    """

    sol_params = []
    q_params = []

    start_time = time.time()
    for r in rows:
        raw_ans = str(r['correct_option'] or '').strip()
        ans = ans_map.get(raw_ans, raw_ans.lower())
        
        exp_en = json.dumps(clean_html_explanation(r['solution_en']), ensure_ascii=False) if r['solution_en'] else "[]"
        exp_hi = json.dumps(clean_html_explanation(r['solution_hi']), ensure_ascii=False) if r.get('solution_hi') else None
        
        stats = json.dumps(r['stats_json'], ensure_ascii=False) if isinstance(r.get('stats_json'), (dict, list)) else (r.get('stats_json') or None)
        tags = json.dumps(r['tags_json'], ensure_ascii=False) if isinstance(r.get('tags_json'), (dict, list)) else (r.get('tags_json') or None)
        gc_raw = r.get('global_concept')
        gc_str = json.dumps(gc_raw, ensure_ascii=False) if isinstance(gc_raw, (dict, list)) else (gc_raw or None)
        
        sol_params.append((
            r['question_id'],
            r['test_id'],
            ans,
            exp_en,
            exp_hi,
            stats,
            tags,
            gc_str,
            r['pos_marks'] or 2.00,
            r['neg_marks'] or 0.50
        ))

        # Extract topic from global_concept for pyq_questions
        gc_data = None
        if isinstance(gc_raw, (dict, list)):
            gc_data = gc_raw
        elif isinstance(gc_raw, str):
            try:
                gc_data = json.loads(gc_raw)
            except Exception:
                gc_data = None

        topic_id = ""
        topic_name = ""
        if isinstance(gc_data, list) and len(gc_data) > 0:
            first = gc_data[0]
            t = first.get('t', {})
            c = first.get('c', {})
            if t.get('title'):
                topic_id = t.get('id', '')
                topic_name = t.get('title', '')
            elif c.get('title'):
                topic_id = c.get('id', '')
                topic_name = c.get('title', '')

        if topic_name:
            q_params.append((topic_id, topic_name, r['question_id']))

    # Batch insert into pyq_solutions
    batch_size = 1000
    for i in range(0, len(sol_params), batch_size):
        chunk = sol_params[i:i + batch_size]
        cur.executemany(insert_sol_sql, chunk)
        conn.commit()

    # Batch update pyq_questions topics
    for i in range(0, len(q_params), batch_size):
        chunk = q_params[i:i + batch_size]
        cur.executemany(update_q_sql, chunk)
        conn.commit()

    elapsed = time.time() - start_time
    print(f"Successfully synced {len(sol_params)} solutions into pyq_solutions and updated {len(q_params)} question topics in {elapsed:.2f}s!")

    cur.close()
    conn.close()

if __name__ == "__main__":
    run_sync()
