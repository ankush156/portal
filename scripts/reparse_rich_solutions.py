import mysql.connector
import json
import re
import html

def fix_image_urls(html_str):
    if not html_str:
        return ''
    return re.sub(r'(src=["\'])//', r'\1https://', html_str)

def clean_html_explanation(html_str):
    if not html_str:
        return []

    # If the HTML is double-escaped or entity-encoded (&lt;p style=...), unescape it first!
    if '&lt;' in html_str or '&amp;lt;' in html_str:
        html_str = html.unescape(html_str)
        # In case of double encoding
        if '&lt;' in html_str:
            html_str = html.unescape(html_str)

    html_str = fix_image_urls(html_str)
    
    blocks = [{
        "type": "html",
        "content": html_str.strip()
    }]
    return blocks

conn = mysql.connector.connect(host='localhost', user='root', password='root', database='Questions')
cur = conn.cursor(dictionary=True)
cur.execute('SELECT * FROM pyq_solutions_html')
rows = cur.fetchall()

update_sql = '''
    UPDATE pyq_solutions
    SET explanation_json = %s,
        explanation_json_hi = %s
    WHERE question_id = %s
'''

for r in rows:
    exp_en = json.dumps(clean_html_explanation(r['solution_en']), ensure_ascii=False)
    exp_hi = json.dumps(clean_html_explanation(r['solution_hi']), ensure_ascii=False) if r.get('solution_hi') else None
    
    cur.execute(update_sql, (
        exp_en,
        exp_hi,
        r['question_id']
    ))

conn.commit()
print(f'Successfully decoded and updated all {len(rows)} solutions in pyq_solutions!')
cur.close()
conn.close()
