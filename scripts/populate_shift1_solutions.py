import mysql.connector
import json
import re
import html

def clean_rich_html(raw_html):
    if not raw_html:
        return ""
    if "&" in raw_html:
        raw_html = html.unescape(raw_html)
        if "&lt;" in raw_html or "&amp;" in raw_html:
            raw_html = html.unescape(raw_html)
    raw_html = re.sub(r'(src=["\'])//', r'\1https://', raw_html)
    return raw_html.strip()

ans_map = {'1': 'a', '2': 'b', '3': 'c', '4': 'd'}

conn = mysql.connector.connect(host='localhost', user='root', password='root')
cur = conn.cursor(dictionary=True)

test_id = '6a0f3ef125f9d428c136a83a'
cur.execute('SELECT qid, test_id, answer_en, solution_en, solution_hi FROM question_bank.questions WHERE test_id = %s', (test_id,))
rows = cur.fetchall()

print(f"Found {len(rows)} solutions for test {test_id} in question_bank.questions")

insert_sql = """
    INSERT INTO Questions.pyq_solutions (
        question_id, test_id, correct_answer, explanation_json, explanation_json_hi,
        pos_marks, neg_marks
    ) VALUES (%s, %s, %s, %s, %s, %s, %s)
    ON DUPLICATE KEY UPDATE
        correct_answer = VALUES(correct_answer),
        explanation_json = VALUES(explanation_json),
        explanation_json_hi = VALUES(explanation_json_hi)
"""

count = 0
for r in rows:
    raw_ans = str(r['answer_en'] or '').strip()
    correct_ans = ans_map.get(raw_ans, 'a')
    
    clean_en = clean_rich_html(r['solution_en'])
    exp_en = json.dumps([{"type": "html", "content": clean_en}], ensure_ascii=False) if clean_en else "[]"
    
    clean_hi = clean_rich_html(r['solution_hi'])
    exp_hi = json.dumps([{"type": "html", "content": clean_hi}], ensure_ascii=False) if clean_hi else None
    
    cur.execute(insert_sql, (
        r['qid'],
        r['test_id'],
        correct_ans,
        exp_en,
        exp_hi,
        2.00,
        0.50
    ))
    count += 1

conn.commit()
print(f"Successfully inserted/updated {count} solutions for Shift 1 into Questions.pyq_solutions!")

cur.close()
conn.close()
