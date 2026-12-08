import mysql.connector
import json
import re
from bs4 import BeautifulSoup

def fix_image_urls(html_str):
    if not html_str:
        return ''
    return re.sub(r'(src=[\"\'])//', r'\1https://', html_str)

def html_to_explanation_json(html_str):
    if not html_str:
        return []

    html_str = fix_image_urls(html_str)
    soup = BeautifulSoup(html_str, 'html.parser')
    blocks = []

    for t in soup.find_all('table'):
        headers = []
        thead = t.find('thead')
        if thead:
            headers = [th.get_text(strip=True) for th in thead.find_all(['th', 'td'])]
        
        rows = []
        tbody = t.find('tbody') or t
        for tr in tbody.find_all('tr'):
            row = [td.get_text(strip=True) for td in tr.find_all('td')]
            if row and row != headers:
                rows.append(row)
        
        if headers or rows:
            blocks.append({
                'type': 'table',
                'headers': headers,
                'rows': rows
            })
        t.decompose()

    for img in soup.find_all('img'):
        src = img.get('src', '')
        if src:
            blocks.append({
                'type': 'image',
                'url': src
            })
        img.decompose()

    for br in soup.find_all('br'):
        br.replace_with('\n')
    for p in soup.find_all('p'):
        p.append('\n\n')

    text_content = soup.get_text().strip()
    if text_content:
        blocks.insert(0, {
            'type': 'text',
            'content': text_content
        })

    return blocks

ans_map = {'1': 'a', '2': 'b', '3': 'c', '4': 'd'}

conn = mysql.connector.connect(host='localhost', user='root', password='root', database='Questions')
cur = conn.cursor(dictionary=True)
cur.execute('SELECT * FROM pyq_solutions_html')
rows = cur.fetchall()

insert_sql = '''
    INSERT INTO pyq_solutions (
        question_id, test_id, correct_answer, explanation_json, explanation_json_hi,
        stats_json, tags_json, global_concept, pos_marks, neg_marks
    ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
'''

for r in rows:
    ans = ans_map.get(str(r['correct_option']).strip(), 'a')
    exp_en = json.dumps(html_to_explanation_json(r['solution_en']), ensure_ascii=False)
    exp_hi = json.dumps(html_to_explanation_json(r['solution_hi']), ensure_ascii=False) if r.get('solution_hi') else None
    
    cur.execute(insert_sql, (
        r['question_id'],
        r['test_id'],
        ans,
        exp_en,
        exp_hi,
        json.dumps(r['stats_json'], ensure_ascii=False) if r.get('stats_json') else None,
        json.dumps(r['tags_json'], ensure_ascii=False) if r.get('tags_json') else None,
        json.dumps(r['global_concept'], ensure_ascii=False) if r.get('global_concept') else None,
        r['pos_marks'] or 2.00,
        r['neg_marks'] or 0.50
    ))

conn.commit()
print(f'Successfully converted {len(rows)} HTML solutions into structured JSON in pyq_solutions!')
cur.close()
conn.close()
