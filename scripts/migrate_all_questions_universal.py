import mysql.connector
import json
import re
import html
import time
from bs4 import BeautifulSoup

def clean_rich_html(raw_html):
    if not raw_html:
        return ""
    if "&" in raw_html:
        raw_html = html.unescape(raw_html)
        if "&lt;" in raw_html or "&amp;" in raw_html:
            raw_html = html.unescape(raw_html)
    raw_html = re.sub(r'(src=["\'])//', r'\1https://', raw_html)
    return raw_html.strip()

def html_to_plain_text(raw_html):
    if not raw_html:
        return ""
    soup = BeautifulSoup(raw_html, "html.parser")
    for br in soup.find_all("br"):
        br.replace_with(" ")
    for p in soup.find_all("p"):
        p.append(" ")
    return soup.get_text().strip()

def build_content_json(raw_html):
    cleaned = clean_rich_html(raw_html)
    if not cleaned:
        return None
    return [{"type": "html", "content": cleaned}]

def build_options_json(opt1, opt2, opt3, opt4):
    opts = []
    mapping = [("a", opt1), ("b", opt2), ("c", opt3), ("d", opt4)]
    for opt_id, raw_opt in mapping:
        opt_html = clean_rich_html(raw_opt)
        opt_text = html_to_plain_text(opt_html) if opt_html else ""
        img_url = ""
        
        if "<img" in opt_html:
            m = re.search(r'src=["\']([^"\']+)["\']', opt_html)
            if m:
                img_url = m.group(1)
                if img_url.startswith("//"):
                    img_url = "https:" + img_url

        opts.append({
            "id": opt_id,
            "text": opt_text,
            "html": opt_html,
            "image": img_url
        })
    return opts

def run_migration():
    conn = mysql.connector.connect(host='localhost', user='root', password='root')
    cur = conn.cursor(dictionary=True)

    print("Fetching all question_ids from Questions.pyq_questions...")
    cur.execute("SELECT question_id FROM Questions.pyq_questions")
    qids = [r['question_id'] for r in cur.fetchall()]
    total = len(qids)
    print(f"Total questions to update: {total}")

    batch_size = 2000
    update_sql = """
        UPDATE Questions.pyq_questions
        SET content_json = %s,
            content_json_hi = %s,
            options_json = %s,
            options_json_hi = %s
        WHERE question_id = %s
    """

    start_time = time.time()
    for i in range(0, total, batch_size):
        chunk = qids[i:i + batch_size]
        format_strings = ','.join(['%s'] * len(chunk))
        
        cur.execute(f"""
            SELECT qid, question_en, question_hi,
                   option_en_1, option_en_2, option_en_3, option_en_4,
                   option_hi_1, option_hi_2, option_hi_3, option_hi_4
            FROM question_bank.questions
            WHERE qid IN ({format_strings})
        """, tuple(chunk))
        
        source_rows = cur.fetchall()
        params = []
        for r in source_rows:
            c_en = json.dumps(build_content_json(r['question_en']), ensure_ascii=False) if r['question_en'] else None
            c_hi = json.dumps(build_content_json(r['question_hi']), ensure_ascii=False) if r['question_hi'] else None
            o_en = json.dumps(build_options_json(r['option_en_1'], r['option_en_2'], r['option_en_3'], r['option_en_4']), ensure_ascii=False)
            has_hi_opts = any([r['option_hi_1'], r['option_hi_2'], r['option_hi_3'], r['option_hi_4']])
            o_hi = json.dumps(build_options_json(r['option_hi_1'], r['option_hi_2'], r['option_hi_3'], r['option_hi_4']), ensure_ascii=False) if has_hi_opts else None
            
            params.append((c_en, c_hi, o_en, o_hi, r['qid']))

        if params:
            cur.executemany(update_sql, params)
            conn.commit()

        processed = min(i + batch_size, total)
        elapsed = time.time() - start_time
        print(f"Processed {processed}/{total} questions ({processed/total*100:.1f}%) in {elapsed:.1f}s")

    print(f"Completed universal questions migration in {time.time() - start_time:.2f} seconds!")
    cur.close()
    conn.close()

if __name__ == "__main__":
    run_migration()
