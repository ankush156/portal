import mysql.connector
import json
import hashlib
import html
import time
from bs4 import BeautifulSoup

def html_to_plain_text(raw_html):
    if not raw_html:
        return ""
    if "&" in raw_html:
        raw_html = html.unescape(raw_html)
    soup = BeautifulSoup(raw_html, "html.parser")
    for br in soup.find_all("br"):
        br.replace_with(" ")
    for p in soup.find_all("p"):
        p.append(" ")
    return soup.get_text().strip()

def run_integration():
    conn = mysql.connector.connect(host='localhost', user='root', password='root', database='Questions')
    cur = conn.cursor(dictionary=True)

    print("=== Step 1: Ensure Core Subjects ===")
    # Check subjects
    cur.execute("SELECT subject_id, name FROM subjects")
    existing_subjs = {r['name'].lower(): r['subject_id'] for r in cur.fetchall()}

    # 1. English
    eng_id = existing_subjs.get('english', 1)

    # 2. General Intelligence & Reasoning
    reasoning_id = None
    for k in ['general intelligence & reasoning', 'general intelligence and reasoning', 'reasoning', 'logical reasoning']:
        if k in existing_subjs:
            reasoning_id = existing_subjs[k]
            break
    if not reasoning_id:
        cur.execute("INSERT INTO subjects (name) VALUES ('General Intelligence & Reasoning')")
        reasoning_id = cur.lastrowid
        print(f"Created Subject 'General Intelligence & Reasoning' (ID: {reasoning_id})")
    else:
        print(f"Found Subject 'General Intelligence & Reasoning' (ID: {reasoning_id})")

    # 3. Quantitative Aptitude
    quant_id = None
    for k in ['quantitative aptitude', 'maths', 'mathematics']:
        if k in existing_subjs:
            quant_id = existing_subjs[k]
            break
    if not quant_id:
        cur.execute("INSERT INTO subjects (name) VALUES ('Quantitative Aptitude')")
        quant_id = cur.lastrowid
    else:
        # Standardize name to Quantitative Aptitude
        cur.execute("UPDATE subjects SET name = 'Quantitative Aptitude' WHERE subject_id = %s", (quant_id,))

    # 4. General Awareness
    ga_id = None
    for k in ['general awareness', 'gs', 'general knowledge']:
        if k in existing_subjs:
            ga_id = existing_subjs[k]
            break
    if not ga_id:
        cur.execute("INSERT INTO subjects (name) VALUES ('General Awareness')")
        ga_id = cur.lastrowid
    else:
        # Standardize name to General Awareness
        cur.execute("UPDATE subjects SET name = 'General Awareness' WHERE subject_id = %s", (ga_id,))

    conn.commit()

    print(f"Core Subjects configured: English={eng_id}, Reasoning={reasoning_id}, Quant={quant_id}, GA={ga_id}")

    subject_mapping = {
        'english': eng_id,
        'spoken english': eng_id,
        'quantitative aptitude': quant_id,
        'mathematics': quant_id,
        'data interpretation': quant_id,
        'logical reasoning': reasoning_id,
        'verbal reasoning': reasoning_id,
        'general intelligence and reasoning': reasoning_id,
        'general intelligence & reasoning': reasoning_id,
        'general knowledge': ga_id,
        'general science': ga_id,
        'current affairs': ga_id,
        'computer awareness': ga_id,
        'banking and financial awareness': ga_id,
    }

    print("\n=== Step 2: Caching Existing Hierarchy ===")
    cur.execute("SELECT sub_subject_id, subject_id, name FROM sub_subjects")
    sub_subject_cache = {(r['subject_id'], r['name'].strip().lower()): r['sub_subject_id'] for r in cur.fetchall()}

    cur.execute("SELECT topic_id, sub_subject_id, name FROM topics")
    topic_cache = {(r['sub_subject_id'], r['name'].strip().lower()): r['topic_id'] for r in cur.fetchall()}

    cur.execute("SELECT sub_topic_id, topic_id, name FROM sub_topics")
    sub_topic_cache = {(r['topic_id'], r['name'].strip().lower()): r['sub_topic_id'] for r in cur.fetchall()}

    print(f"Existing in DB: {len(sub_subject_cache)} sub-subjects, {len(topic_cache)} topics, {len(sub_topic_cache)} sub-topics")

    print("\n=== Step 3: Seeding Hierarchy from PYQ Solutions ===")
    cur.execute("""
        SELECT s.question_id, s.test_id, s.correct_answer, s.explanation_json, s.global_concept,
               q.content_json, q.options_json, t.name as test_name
        FROM pyq_solutions s
        JOIN pyq_questions q ON s.question_id = q.question_id
        LEFT JOIN pyq_tests t ON s.test_id = t.test_id
        WHERE s.global_concept IS NOT NULL AND s.global_concept != '' AND s.global_concept != '[]'
    """)
    sol_rows = cur.fetchall()
    print(f"Found {len(sol_rows)} questions with full taxonomy to process")

    new_sub_subjects = 0
    new_topics = 0
    new_sub_topics = 0

    questions_to_insert = []

    for r in sol_rows:
        gc = json.loads(r['global_concept']) if isinstance(r['global_concept'], str) else r['global_concept']
        if not gc or not isinstance(gc, list):
            continue
        first = gc[0]

        raw_s = first.get('s', {}).get('title', '').strip()
        raw_c = first.get('c', {}).get('title', '').strip()
        raw_t = first.get('t', {}).get('title', '').strip()
        raw_st = first.get('st', {}).get('title', '').strip()

        # Map to subject_id
        s_id = subject_mapping.get(raw_s.lower(), ga_id)
        c_name = raw_c if raw_c else "General"
        t_name = raw_t if raw_t else c_name
        st_name = raw_st if raw_st else "General"

        # 1. Resolve sub_subject_id
        ss_key = (s_id, c_name.lower())
        if ss_key not in sub_subject_cache:
            cur.execute("INSERT INTO sub_subjects (subject_id, name) VALUES (%s, %s)", (s_id, c_name))
            ss_id = cur.lastrowid
            sub_subject_cache[ss_key] = ss_id
            new_sub_subjects += 1
        else:
            ss_id = sub_subject_cache[ss_key]

        # 2. Resolve topic_id
        t_key = (ss_id, t_name.lower())
        if t_key not in topic_cache:
            cur.execute("INSERT INTO topics (sub_subject_id, name) VALUES (%s, %s)", (ss_id, t_name))
            top_id = cur.lastrowid
            topic_cache[t_key] = top_id
            new_topics += 1
        else:
            top_id = topic_cache[t_key]

        # 3. Resolve sub_topic_id
        st_key = (top_id, st_name.lower())
        if st_key not in sub_topic_cache:
            cur.execute("INSERT INTO sub_topics (topic_id, name) VALUES (%s, %s)", (top_id, st_name))
            subtop_id = cur.lastrowid
            sub_topic_cache[st_key] = subtop_id
            new_sub_topics += 1
        else:
            subtop_id = sub_topic_cache[st_key]

        # Extract plain text question & options for fallback
        c_json = r['content_json']
        o_json = r['options_json']
        
        # Parse question text
        q_text = ""
        if isinstance(c_json, str):
            try:
                c_data = json.loads(c_json)
            except Exception:
                c_data = None
        else:
            c_data = c_json

        if isinstance(c_data, list) and len(c_data) > 0:
            q_text = html_to_plain_text(c_data[0].get('content', ''))
        elif isinstance(c_data, dict):
            q_text = html_to_plain_text(c_data.get('html', '') or c_data.get('text', ''))

        if not q_text:
            q_text = "Question " + r['question_id']

        # Parse options text
        opts_map = {'a': '', 'b': '', 'c': '', 'd': ''}
        if isinstance(o_json, str):
            try:
                o_data = json.loads(o_json)
            except Exception:
                o_data = []
        else:
            o_data = o_json or []

        if isinstance(o_data, list):
            for opt in o_data:
                oid = opt.get('id', '').lower()
                if oid in opts_map:
                    opts_map[oid] = opt.get('text', '') or html_to_plain_text(opt.get('html', ''))

        q_hash = hashlib.sha256(q_text.encode('utf-8')).hexdigest()
        
        # Test name / asked_in
        test_title = r['test_name'] or "SSC PYQ"
        if len(test_title) > 250:
            test_title = test_title[:250]

        questions_to_insert.append((
            r['question_id'],
            s_id,
            ss_id,
            top_id,
            subtop_id,
            q_text,
            q_hash,
            opts_map['a'],
            opts_map['b'],
            opts_map['c'],
            opts_map['d'],
            r['correct_answer'],
            json.dumps(c_json if isinstance(c_json, (list, dict)) else json.loads(c_json or "[]"), ensure_ascii=False),
            json.dumps(o_json if isinstance(o_json, (list, dict)) else json.loads(o_json or "[]"), ensure_ascii=False),
            json.dumps(r['explanation_json'] if isinstance(r['explanation_json'], (list, dict)) else json.loads(r['explanation_json'] or "[]"), ensure_ascii=False),
            test_title,
            "Previous Year Paper",
            1
        ))

    conn.commit()
    print(f"Hierarchy Seeding Complete: Added {new_sub_subjects} new sub-subjects, {new_topics} new topics, {new_sub_topics} new sub-topics!")

    print("\n=== Step 4: Syncing Questions into Main Question Bank ===")
    insert_q_sql = """
        INSERT INTO questions (
            question_id, subject_id, sub_subject_id, topic_id, sub_topic_id,
            question, question_hash,
            option_a, option_b, option_c, option_d,
            correct_answer,
            content_json, options_json, explanation_json,
            asked_in, source, is_active
        ) VALUES (
            %s, %s, %s, %s, %s,
            %s, %s,
            %s, %s, %s, %s,
            %s,
            %s, %s, %s,
            %s, %s, %s
        )
        ON DUPLICATE KEY UPDATE
            subject_id = VALUES(subject_id),
            sub_subject_id = VALUES(sub_subject_id),
            topic_id = VALUES(topic_id),
            sub_topic_id = VALUES(sub_topic_id),
            question = VALUES(question),
            option_a = VALUES(option_a),
            option_b = VALUES(option_b),
            option_c = VALUES(option_c),
            option_d = VALUES(option_d),
            correct_answer = VALUES(correct_answer),
            content_json = VALUES(content_json),
            options_json = VALUES(options_json),
            explanation_json = VALUES(explanation_json),
            asked_in = VALUES(asked_in),
            source = VALUES(source),
            is_active = 1
    """

    batch_size = 500
    for i in range(0, len(questions_to_insert), batch_size):
        chunk = questions_to_insert[i:i + batch_size]
        cur.executemany(insert_q_sql, chunk)
        conn.commit()

    print(f"Successfully synced {len(questions_to_insert)} questions into the main `questions` table!")

    cur.close()
    conn.close()

if __name__ == "__main__":
    t0 = time.time()
    run_integration()
    print(f"Total time taken: {time.time() - t0:.2f} seconds")
