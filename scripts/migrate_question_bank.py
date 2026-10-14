"""
Migration script: question_bank -> question_bank_mig
Processes initial batch (e.g. 100 questions).
"""

import re
import json
import mysql.connector
from bs4 import BeautifulSoup


DB_CONFIG = {
    "host": "localhost",
    "user": "root",
    "password": "root",
    "charset": "utf8mb4",
    "collation": "utf8mb4_unicode_ci",
}


def get_connection(database=None):
    cfg = dict(DB_CONFIG)
    if database:
        cfg["database"] = database
    return mysql.connector.connect(**cfg)


def fix_image_urls(html_str):
    if not html_str:
        return ""
    # Normalize protocol-relative URLs
    return re.sub(r'(src=["\'])//', r'\1https://', html_str)


def html_to_content_json(html_str):
    """
    Parses HTML content and returns a dictionary with 'text' and optional rich blocks.
    Preserves clean text, tables, and images.
    """
    if not html_str:
        return {"text": ""}

    html_str = fix_image_urls(html_str)
    soup = BeautifulSoup(html_str, "html.parser")

    # Extract tables if present
    tables = []
    for t in soup.find_all("table"):
        headers = []
        thead = t.find("thead")
        if thead:
            headers = [th.get_text(strip=True) for th in thead.find_all(["th", "td"])]
        
        rows = []
        tbody = t.find("tbody") or t
        for tr in tbody.find_all("tr"):
            row = [td.get_text(strip=True) for td in tr.find_all("td")]
            if row and row != headers:
                rows.append(row)
        
        if rows or headers:
            tables.append({"headers": headers, "rows": rows})

    # Extract images if present
    images = []
    for img in soup.find_all("img"):
        src = img.get("src", "")
        if src:
            images.append({"url": src})

    # Text extraction: get clean text preserving basic line breaks
    for br in soup.find_all("br"):
        br.replace_with("\n")
    for p in soup.find_all("p"):
        p.append("\n")

    clean_text = soup.get_text().strip()

    res = {"text": clean_text}
    if tables:
        res["tables"] = tables
    if images:
        res["images"] = images

    return res


def html_to_options_json(opt1, opt2, opt3, opt4, img1="", img2="", img3="", img4=""):
    """
    Builds options_json list: [{"id": "a", "text": "..."}, ...]
    """
    mapping = [
        ("a", opt1, img1),
        ("b", opt2, img2),
        ("c", opt3, img3),
        ("d", opt4, img4),
    ]

    opts = []
    for opt_id, raw_html, raw_img in mapping:
        text = ""
        img_url = ""

        if raw_html:
            raw_html = fix_image_urls(raw_html)
            soup = BeautifulSoup(raw_html, "html.parser")
            # In case an image is inside the option HTML
            img_in_soup = soup.find("img")
            if img_in_soup and img_in_soup.get("src"):
                img_url = img_in_soup.get("src")
            text = soup.get_text(strip=True)

        if raw_img and not img_url:
            img_url = re.sub(r"^//", "https://", raw_img.strip())

        item = {"id": opt_id, "text": text}
        if img_url:
            item["image"] = img_url
        opts.append(item)

    return opts


def html_to_explanation_json(html_str):
    """
    Builds explanation_json list: [{"type": "text", "content": "..."}, {"type": "table", ...}]
    Matches frontend renderExplanation expectations.
    """
    if not html_str:
        return []

    html_str = fix_image_urls(html_str)
    soup = BeautifulSoup(html_str, "html.parser")
    blocks = []

    # Tables
    for t in soup.find_all("table"):
        headers = []
        thead = t.find("thead")
        if thead:
            headers = [th.get_text(strip=True) for th in thead.find_all(["th", "td"])]
        
        rows = []
        tbody = t.find("tbody") or t
        for tr in tbody.find_all("tr"):
            row = [td.get_text(strip=True) for td in tr.find_all("td")]
            if row and row != headers:
                rows.append(row)
        
        if headers or rows:
            blocks.append({
                "type": "table",
                "headers": headers,
                "rows": rows
            })
        t.decompose()

    # Images
    for img in soup.find_all("img"):
        src = img.get("src", "")
        if src:
            blocks.append({
                "type": "image",
                "url": src
            })
        img.decompose()

    # Text blocks
    for br in soup.find_all("br"):
        br.replace_with("\n")
    for p in soup.find_all("p"):
        p.append("\n\n")

    text_content = soup.get_text().strip()
    if text_content:
        # Prepend or append text block
        blocks.insert(0, {
            "type": "text",
            "content": text_content
        })

    return blocks


def convert_answer(ans):
    ans_map = {"1": "a", "2": "b", "3": "c", "4": "d"}
    return ans_map.get(str(ans).strip(), "a")


def create_schema():
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute("CREATE DATABASE IF NOT EXISTS question_bank_mig CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;")
    cursor.execute("USE question_bank_mig;")

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS tests (
        test_id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(500) NOT NULL,
        duration_minutes INT DEFAULT 60,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS questions (
        question_id VARCHAR(64) PRIMARY KEY,
        test_id VARCHAR(64),
        sec_id VARCHAR(64),
        section_name VARCHAR(255),
        topic_id VARCHAR(64),
        topic_name VARCHAR(255),
        content_json JSON,
        comprehensive_en MEDIUMTEXT,
        options_json JSON,
        correct_answer ENUM('a', 'b', 'c', 'd') NOT NULL,
        explanation_json JSON,
        content_json_hi JSON,
        comprehensive_hi MEDIUMTEXT,
        options_json_hi JSON,
        explanation_json_hi JSON,
        marks DECIMAL(4, 2) DEFAULT 2.00,
        avg_time DECIMAL(8, 2),
        answer_type VARCHAR(64) DEFAULT 'optional',
        is_active TINYINT(1) DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_test_id (test_id),
        INDEX idx_sec_id (sec_id),
        INDEX idx_topic_id (topic_id),
        CONSTRAINT fk_mig_test FOREIGN KEY (test_id) REFERENCES tests(test_id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    """)

    conn.commit()
    cursor.close()
    conn.close()
    print("Database and tables created successfully.")


def run_migration(limit=100):
    src_conn = get_connection(database="question_bank")
    dest_conn = get_connection(database="question_bank_mig")
    
    src_cursor = src_conn.cursor(dictionary=True)
    dest_cursor = dest_conn.cursor()

    # 1. Fetch source questions
    src_cursor.execute(f"""
        SELECT 
            qid, test_id, sec_id, section_name, topic_id, topic_name,
            marks, avg_time, answer_type,
            question_en, question_hi,
            question_en_image, question_hi_image,
            comprehensive_en, comprehensive_hi,
            option_en_1, option_en_2, option_en_3, option_en_4,
            option_hi_1, option_hi_2, option_hi_3, option_hi_4,
            option_en_image1, option_en_image2, option_en_image3, option_en_image4,
            option_hi_image1, option_hi_image2, option_hi_image3, option_hi_image4,
            answer_en,
            solution_en, solution_hi
        FROM questions
        LIMIT {limit};
    """)
    rows = src_cursor.fetchall()
    print(f"Fetched {len(rows)} questions from question_bank.")

    # 2. Extract needed test_ids and insert into dest tests
    test_ids = list({r["test_id"] for r in rows if r["test_id"]})
    if test_ids:
        format_strings = ','.join(['%s'] * len(test_ids))
        src_cursor.execute(f"SELECT test_id, series_name, series_time FROM tests WHERE test_id IN ({format_strings})", tuple(test_ids))
        test_rows = src_cursor.fetchall()

        insert_test_sql = """
            INSERT INTO tests (test_id, name, duration_minutes)
            VALUES (%s, %s, %s)
            ON DUPLICATE KEY UPDATE name=VALUES(name), duration_minutes=VALUES(duration_minutes)
        """
        for t in test_rows:
            dest_cursor.execute(insert_test_sql, (t["test_id"], t["series_name"], t["series_time"] or 60))
        dest_conn.commit()
        print(f"Migrated {len(test_rows)} tests referenced by these questions.")

    # 3. Migrate questions
    insert_q_sql = """
        INSERT INTO questions (
            question_id, test_id, sec_id, section_name, topic_id, topic_name,
            content_json, comprehensive_en, options_json, correct_answer, explanation_json,
            content_json_hi, comprehensive_hi, options_json_hi, explanation_json_hi,
            marks, avg_time, answer_type
        ) VALUES (
            %s, %s, %s, %s, %s, %s,
            %s, %s, %s, %s, %s,
            %s, %s, %s, %s,
            %s, %s, %s
        )
        ON DUPLICATE KEY UPDATE
            test_id=VALUES(test_id),
            section_name=VALUES(section_name),
            topic_name=VALUES(topic_name),
            content_json=VALUES(content_json),
            options_json=VALUES(options_json),
            correct_answer=VALUES(correct_answer),
            explanation_json=VALUES(explanation_json)
    """

    count = 0
    for r in rows:
        q_id = r["qid"]
        c_json_en = json.dumps(html_to_content_json(r["question_en"]), ensure_ascii=False)
        opts_json_en = json.dumps(html_to_options_json(
            r["option_en_1"], r["option_en_2"], r["option_en_3"], r["option_en_4"],
            r.get("option_en_image1"), r.get("option_en_image2"), r.get("option_en_image3"), r.get("option_en_image4")
        ), ensure_ascii=False)
        exp_json_en = json.dumps(html_to_explanation_json(r["solution_en"]), ensure_ascii=False)

        # Hindi
        c_json_hi = json.dumps(html_to_content_json(r["question_hi"]), ensure_ascii=False) if r.get("question_hi") else None
        opts_json_hi = json.dumps(html_to_options_json(
            r.get("option_hi_1"), r.get("option_hi_2"), r.get("option_hi_3"), r.get("option_hi_4"),
            r.get("option_hi_image1"), r.get("option_hi_image2"), r.get("option_hi_image3"), r.get("option_hi_image4")
        ), ensure_ascii=False) if (r.get("option_hi_1") or r.get("option_hi_2")) else None
        exp_json_hi = json.dumps(html_to_explanation_json(r["solution_hi"]), ensure_ascii=False) if r.get("solution_hi") else None

        ans = convert_answer(r["answer_en"])

        dest_cursor.execute(insert_q_sql, (
            q_id,
            r["test_id"],
            r["sec_id"],
            r["section_name"],
            r["topic_id"],
            r["topic_name"],
            c_json_en,
            r["comprehensive_en"],
            opts_json_en,
            ans,
            exp_json_en,
            c_json_hi,
            r["comprehensive_hi"],
            opts_json_hi,
            exp_json_hi,
            r["marks"] or 2.00,
            r["avg_time"],
            r["answer_type"] or "optional"
        ))
        count += 1

    dest_conn.commit()
    print(f"Successfully migrated {count} questions to question_bank_mig.")

    src_cursor.close()
    dest_cursor.close()
    src_conn.close()
    dest_conn.close()


if __name__ == "__main__":
    create_schema()
    run_migration(100)
