"""
Dashboard analytics & recent exams queries, strictly scoped to user_id.
Works identically on both PostgreSQL (Supabase) and MySQL.
"""

from datetime import date, datetime, timedelta
from typing import Optional


def _normalize_subject(raw_name: str) -> str:
    if not raw_name:
        return "General"
    low = raw_name.strip().lower()
    if "english" in low:
        return "English"
    if "quant" in low or "math" in low or "data interpretation" in low:
        return "Quantitative Aptitude"
    if "reasoning" in low or "intelligence" in low:
        return "General Intelligence & Reasoning"
    if "awareness" in low or "knowledge" in low or "science" in low or "current affairs" in low:
        return "General Awareness"
    return raw_name.strip()


def _compute_max_streak(active_dates: list[str]) -> int:
    if not active_dates:
        return 0
    parsed = sorted({date.fromisoformat(d) for d in active_dates})
    best = 1
    cur = 1
    for i in range(1, len(parsed)):
        if (parsed[i] - parsed[i - 1]) == timedelta(days=1):
            cur += 1
            if cur > best:
                best = cur
        else:
            cur = 1
    return best


def get_dashboard_stats(conn, user_id: int, year: Optional[int] = None) -> dict:
    target_year = year or datetime.now().year
    cursor = conn.cursor(dictionary=True)

    try:
        # ------------------------------------------------------------
        # 1. Solved Questions Breakdown (Top 3 Subjects + Others)
        # ------------------------------------------------------------
        subj_counts: dict[str, int] = {}

        cursor.execute(
            """
            SELECT s.name AS subj, COUNT(taa.question_id) AS cnt
            FROM test_attempt_answers taa
            JOIN test_attempts ta ON taa.attempt_id = ta.attempt_id
            JOIN questions q ON taa.question_id = q.question_id
            JOIN subjects s ON q.subject_id = s.subject_id
            WHERE ta.user_id = %s AND taa.selected_answer IS NOT NULL
            GROUP BY s.name
            """,
            (user_id,),
        )
        for row in cursor.fetchall():
            key = _normalize_subject(row["subj"])
            subj_counts[key] = subj_counts.get(key, 0) + int(row["cnt"] or 0)

        cursor.execute(
            """
            SELECT COALESCE(pq.section_name, 'General') AS subj, COUNT(paa.question_id) AS cnt
            FROM pyq_test_attempt_answers paa
            JOIN pyq_test_attempts pa ON paa.attempt_id = pa.attempt_id
            JOIN pyq_questions pq ON paa.question_id = pq.question_id
            WHERE pa.user_id = %s AND paa.selected_answer IS NOT NULL
            GROUP BY pq.section_name
            """,
            (user_id,),
        )
        for row in cursor.fetchall():
            key = _normalize_subject(row["subj"])
            subj_counts[key] = subj_counts.get(key, 0) + int(row["cnt"] or 0)

        cursor.execute(
            """
            SELECT s.name AS subj, COUNT(pa.question_id) AS cnt
            FROM practice_answers pa
            JOIN practice_sessions ps ON pa.session_id = ps.session_id
            JOIN questions q ON pa.question_id = q.question_id
            JOIN subjects s ON q.subject_id = s.subject_id
            WHERE ps.user_id = %s AND pa.selected_answer IS NOT NULL
            GROUP BY s.name
            """,
            (user_id,),
        )
        for row in cursor.fetchall():
            key = _normalize_subject(row["subj"])
            subj_counts[key] = subj_counts.get(key, 0) + int(row["cnt"] or 0)

        sorted_subjects = sorted(subj_counts.items(), key=lambda x: x[1], reverse=True)
        total_solved = sum(cnt for _, cnt in sorted_subjects)

        top3 = [{"name": name, "solved": cnt} for name, cnt in sorted_subjects[:3]]
        others_cnt = sum(cnt for _, cnt in sorted_subjects[3:])
        breakdown = top3 + [{"name": "Others", "solved": others_cnt}]

        # ------------------------------------------------------------
        # 2. All-Time Daily Activity (Heatmap + Streaks + Year Filter)
        # ------------------------------------------------------------
        all_daily: dict[str, dict[str, int]] = {}

        def _add_day(day_val, quizzes: int, solved: int):
            if not day_val:
                return
            d_str = day_val.isoformat() if hasattr(day_val, "isoformat") else str(day_val)[:10]
            if d_str not in all_daily:
                all_daily[d_str] = {"quizzes": 0, "questions_solved": 0}
            all_daily[d_str]["quizzes"] += int(quizzes or 0)
            all_daily[d_str]["questions_solved"] += int(solved or 0)

        cursor.execute(
            """
            SELECT
                DATE(started_at) AS d,
                COUNT(*) AS quizzes,
                COALESCE(SUM(correct_count + incorrect_count), 0) AS solved
            FROM test_attempts
            WHERE user_id = %s AND started_at IS NOT NULL
            GROUP BY DATE(started_at)
            """,
            (user_id,),
        )
        for row in cursor.fetchall():
            _add_day(row["d"], row["quizzes"], row["solved"])

        cursor.execute(
            """
            SELECT
                DATE(started_at) AS d,
                COUNT(*) AS quizzes,
                COALESCE(SUM(correct_count + incorrect_count), 0) AS solved
            FROM pyq_test_attempts
            WHERE user_id = %s AND started_at IS NOT NULL
            GROUP BY DATE(started_at)
            """,
            (user_id,),
        )
        for row in cursor.fetchall():
            _add_day(row["d"], row["quizzes"], row["solved"])

        cursor.execute(
            """
            SELECT
                DATE(ps.ended_at) AS d,
                COUNT(DISTINCT ps.session_id) AS quizzes,
                COUNT(pa.question_id) AS solved
            FROM practice_sessions ps
            LEFT JOIN practice_answers pa
                ON ps.session_id = pa.session_id AND pa.selected_answer IS NOT NULL
            WHERE ps.user_id = %s AND ps.ended_at IS NOT NULL
            GROUP BY DATE(ps.ended_at)
            """,
            (user_id,),
        )
        for row in cursor.fetchall():
            _add_day(row["d"], row["quizzes"], row["solved"])

        active_dates_all = [d for d, v in all_daily.items() if v["quizzes"] > 0]
        all_time_max_streak = _compute_max_streak(active_dates_all)
        total_submissions_all_time = sum(v["quizzes"] for v in all_daily.values())

        year_prefix = f"{target_year}-"
        daily_stats = {d: v for d, v in all_daily.items() if d.startswith(year_prefix)}
        total_submissions_year = sum(v["quizzes"] for v in daily_stats.values())
        total_active_days = sum(1 for v in daily_stats.values() if v["quizzes"] > 0)

        years_set = {2025, 2026, 2027}
        for d in all_daily:
            try:
                years_set.add(int(d[:4]))
            except ValueError:
                pass
        available_years = sorted(years_set, reverse=True)

        # ------------------------------------------------------------
        # 3. Milestone Badges
        # ------------------------------------------------------------
        milestones = [
            ("first_quiz", "First Quiz Completed", total_submissions_all_time >= 1, f"{min(total_submissions_all_time, 1)} / 1 quiz"),
            ("solved_100", "100 Questions Solved", total_solved >= 100, f"{min(total_solved, 100)} / 100 solved"),
            ("streak_7", "7-Day Study Streak", all_time_max_streak >= 7, f"{min(all_time_max_streak, 7)} / 7 days"),
            ("solved_500", "500 Questions Solved", total_solved >= 500, f"{min(total_solved, 500)} / 500 solved"),
            ("solved_1000", "1,000 Questions Solved", total_solved >= 1000, f"{min(total_solved, 1000)} / 1,000 solved"),
            ("streak_30", "30-Day Study Streak", all_time_max_streak >= 30, f"{min(all_time_max_streak, 30)} / 30 days"),
        ]
        earned = [{"id": bid, "title": title} for bid, title, ok, _ in milestones if ok]
        next_locked = next(
            ({"id": bid, "title": title, "progress": prog} for bid, title, ok, prog in milestones if not ok),
            {"id": "master", "title": "All Milestones Unlocked!", "progress": "Complete"},
        )

        return {
            "total_solved": total_solved,
            "subjects": breakdown,
            "badges": {
                "count": len(earned),
                "earned": earned,
                "next_locked": next_locked,
            },
            "heatmap": {
                "year": target_year,
                "available_years": available_years,
                "total_submissions_year": total_submissions_year,
                "total_active_days": total_active_days,
                "all_time_max_streak": all_time_max_streak,
                "daily_stats": daily_stats,
            },
        }
    finally:
        cursor.close()


def get_recent_exams(
    conn,
    user_id: int,
    limit: int = 5,
    offset: int = 0,
    date_str: Optional[str] = None,
) -> dict:
    cursor = conn.cursor(dictionary=True)
    try:
        date_filter_ta = "AND DATE(ta.started_at) = %s" if date_str else ""
        date_filter_pa = "AND DATE(pa.started_at) = %s" if date_str else ""
        date_filter_ps = "AND DATE(ps.ended_at) = %s" if date_str else ""

        params = [user_id]
        if date_str:
            params.append(date_str)
        params.append(user_id)
        if date_str:
            params.append(date_str)
        params.append(user_id)
        if date_str:
            params.append(date_str)
        params.extend([limit + 1, offset])

        query = f"""
            SELECT * FROM (
                SELECT
                    ta.attempt_id AS id,
                    'test' AS exam_type,
                    COALESCE(
                        mt.mock_name,
                        cmt.name,
                        CASE
                            WHEN t.subject_id IS NULL THEN 'Revision Test'
                            ELSE CONCAT(COALESCE(s.name, 'Custom'), ' Quiz')
                        END
                    ) AS test_name,
                    ta.started_at AS attempt_date,
                    ta.score AS score,
                    ta.total_questions AS total_questions,
                    ta.accuracy AS accuracy,
                    CONCAT('/analysis/', ta.attempt_id) AS review_url
                FROM test_attempts ta
                JOIN tests t ON ta.test_id = t.test_id
                LEFT JOIN mock_tests mt ON t.mock_test_id = mt.mock_test_id
                LEFT JOIN custom_mock_tests cmt ON t.custom_mock_test_id = cmt.custom_mock_test_id
                LEFT JOIN subjects s ON t.subject_id = s.subject_id
                WHERE ta.user_id = %s {date_filter_ta}

                UNION ALL

                SELECT
                    pa.attempt_id AS id,
                    'pyq' AS exam_type,
                    CASE
                        WHEN pa.section_filter IS NOT NULL AND pa.section_filter != ''
                        THEN CONCAT(pt.name, ' [', pa.section_filter, ']')
                        ELSE pt.name
                    END AS test_name,
                    pa.started_at AS attempt_date,
                    pa.score AS score,
                    pa.total_questions AS total_questions,
                    pa.accuracy AS accuracy,
                    CONCAT('/analysis/', pa.attempt_id) AS review_url
                FROM pyq_test_attempts pa
                JOIN pyq_tests pt ON pa.test_id = pt.test_id
                WHERE pa.user_id = %s {date_filter_pa}

                UNION ALL

                SELECT
                    ps.session_id AS id,
                    'practice' AS exam_type,
                    CONCAT(COALESCE(s.name, 'Mixed'), ' Practice Session') AS test_name,
                    ps.ended_at AS attempt_date,
                    NULL AS score,
                    COUNT(psq.question_id) AS total_questions,
                    CASE
                        WHEN COUNT(CASE WHEN ans.selected_answer IS NOT NULL THEN 1 END) > 0
                        THEN ROUND(
                            COUNT(CASE WHEN ans.is_correct IS TRUE THEN 1 END) * 100.0
                            / COUNT(CASE WHEN ans.selected_answer IS NOT NULL THEN 1 END),
                            2
                        )
                        ELSE 0
                    END AS accuracy,
                    CONCAT('/practice/session/', ps.session_id) AS review_url
                FROM practice_sessions ps
                LEFT JOIN subjects s ON ps.subject_id = s.subject_id
                LEFT JOIN practice_session_questions psq ON ps.session_id = psq.session_id
                LEFT JOIN practice_answers ans
                    ON ps.session_id = ans.session_id AND psq.question_id = ans.question_id
                WHERE ps.user_id = %s AND ps.ended_at IS NOT NULL {date_filter_ps}
                GROUP BY ps.session_id, s.name, ps.ended_at
            ) combined
            ORDER BY attempt_date DESC
            LIMIT %s OFFSET %s
        """

        cursor.execute(query, params)
        rows = cursor.fetchall()
        has_more = len(rows) > limit
        items = rows[:limit]

        for r in items:
            if r.get("attempt_date"):
                r["attempt_date"] = r["attempt_date"].isoformat()
            if r.get("score") is not None:
                r["score"] = float(r["score"])
            if r.get("accuracy") is not None:
                r["accuracy"] = float(r["accuracy"])
            r["total_questions"] = int(r.get("total_questions") or 0)

        return {"items": items, "has_more": has_more}
    finally:
        cursor.close()
