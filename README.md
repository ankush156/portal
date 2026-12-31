# 📚 Test Portal

A full-stack eexam preparation platform built with **FastAPI** and **Vanilla HTML/CSS/JS**, backed by **MySQL**. It lets you manage a question bank, generate topic-wise tests, run practice sessions, take mock exams, review your attempts with detailed analytics, bookmark questions for later, and build a personal revision list.

---

## ✨ Features

| Feature                         | Description                                                                                                              |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Question Bank**         | Store MCQs organised into a 4-level hierarchy: Subject → Sub-Subject → Topic → Sub-Topic                              |
| **Smart Test Generation** | Generate tests by any hierarchy level with optional filters (difficulty, rating, source, exam name, history, popularity) |
| **Mock Tests**            | Ingest predefined mock-test JSON payloads; start a mock test session that maps to the standard test flow                 |
| **Practice Mode**         | Flashcard-style infinite practice sessions; answers are saved and used to improve question scoring                       |
| **Attempt Analysis**      | Full post-test analysis with per-question breakdown, time spent, watch-out flags, and attempt history                    |
| **Bookmarks**             | Save questions during or after a test for quick access later                                                             |
| **Revision**              | Add questions to a personal revision list with notes                                                                     |
| **Duplicate Detection**   | SHA-256 hash of normalised question text prevents duplicate questions per sub-topic                                      |
| **Adaptive Scoring**      | Each question carries a dynamic`score` that shifts based on correct/incorrect attempts                                 |

---

## 🗂️ Project Structure

```
Portal/
├── main.py                  # FastAPI app entry-point; mounts routes & static files
├── migrate_practice.py      # One-off migration script for practice session tables
│
├── database/
│   ├── database.py          # MySQL connection context-manager
│   ├── models.py            # DDL (CREATE TABLE) + shared CRUD helpers
│   ├── question_bank.py     # Question retrieval / filtering logic
│   ├── tests.py             # Test creation & question snapshot helpers
│   ├── attempts.py          # Attempt persistence, scoring, history queries
│   ├── bookmarks.py         # Bookmark add/remove/list
│   ├── revision.py          # Revision list management
│   ├── practice.py          # Practice session creation & answer saving
│   ├── mock_tests.py        # Mock test CRUD
│   ├── hierarchy.py         # Subject → Sub-subject → Topic → Sub-topic tree
│   └── questions.py         # Per-question detail & update helpers
│
├── routes/
│   ├── questions.py         # GET /api/hierarchy, GET/PATCH question endpoints
│   ├── tests.py             # POST /api/generate-test, GET /api/tests/{id}
│   ├── attempts.py          # POST/GET /api/attempts, PATCH watch-out
│   ├── bookmarks.py         # GET/POST/DELETE /api/bookmarks
│   ├── revision.py          # GET/POST/DELETE /api/revision
│   ├── practice.py          # POST /api/practice/generate, /submit, GET /sessions
│   └── mock_tests.py        # GET/POST /api/mock-tests, POST /start
│
├── schemas/
│   ├── __init__.py          # Re-exports common request models
│   ├── attempts.py          # Pydantic models for attempt requests/responses
│   ├── bookmarks.py         # Bookmark schemas
│   ├── practice.py          # Practice session schemas
│   ├── revision.py          # Revision schemas
│   ├── questions.py         # Question detail schemas
│   └── tests.py             # Test generation schemas
│
└── frontend/
    ├── home/                # Home page – test configuration & generation
    ├── test/                # Test-taking page (timer, navigation, submit)
    ├── analysis/            # Post-attempt analysis & answer review
    ├── attempted/           # History of all past attempts
    ├── bookmarks/           # Bookmarked questions browser
    ├── revision/            # Revision list
    ├── practice/            # Practice session configuration
    ├── practice-session/    # Active practice session
    ├── mock_tests/          # Mock test listing & ingestion
    └── components/          # Shared UI components
```

---

## 🗃️ Database Schema

```
subjects
  └── sub_subjects
        └── topics
              └── sub_topics
                    └── questions (UUID PK, options a-d, correct_answer, score, hash)

users
mock_tests  ──< mock_test_questions >── questions
tests       ──< test_questions      >── questions
test_attempts ──< test_attempt_answers >── questions
question_bookmarks
practice_sessions ──< practice_session_questions >── questions
practice_answers
```

> All tables are created automatically on startup via `create_tables()`. A default `guest` user is also seeded.

---

## ⚙️ Prerequisites

| Requirement  | Version                                                            |
| ------------ | ------------------------------------------------------------------ |
| Python       | 3.10+                                                              |
| MySQL        | 8.0+                                                               |
| pip packages | `fastapi`, `uvicorn`, `mysql-connector-python`, `pydantic` |

---

## 🚀 Getting Started

### 1. Clone the repository

```bash
git clone <repo-url>
cd Portal
```

### 2. Install dependencies

```bash
pip install fastapi uvicorn mysql-connector-python pydantic
```

### 3. Configure the database

Edit `database/database.py` with your MySQL credentials:

```python
conn = mysql.connector.connect(
    host="localhost",
    database="Questions",   # create this database first
    user="root",
    password="root",
    ...
)
```

Create the MySQL database:

```sql
CREATE DATABASE Questions CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```

### 4. Run the server

```bash
py -m uvicorn main:app --reload
```

The app will be available at **http://127.0.0.1:8000**.
All tables are created and the guest user is seeded automatically on the first startup.

---

## 🌐 Pages & Routes

| URL                                | Description                           |
| ---------------------------------- | ------------------------------------- |
| `/`                              | Home – configure and generate a test |
| `/tests/{test_id}`               | Take a test                           |
| `/analysis/{attempt_id}`         | View attempt analysis                 |
| `/attempted`                     | All past attempts                     |
| `/bookmarks`                     | Bookmarked questions                  |
| `/revision`                      | Revision list                         |
| `/practice`                      | Configure a practice session          |
| `/practice/session/{session_id}` | Active practice session               |
| `/mock-tests`                    | Browse & ingest mock tests            |

---

## 🔌 API Reference

### Questions & Hierarchy

| Method  | Endpoint                  | Description                                                   |
| ------- | ------------------------- | ------------------------------------------------------------- |
| `GET` | `/api/hierarchy`        | Returns the full subject tree                                 |
| `GET` | `/api/filters-metadata` | Unique`asked_in` and `source` values for filter dropdowns |

### Tests

| Method   | Endpoint                          | Description                                                               |
| -------- | --------------------------------- | ------------------------------------------------------------------------- |
| `POST` | `/api/generate-test`            | Generate a new test with optional filters (Max 100 questions per request) |
| `GET`  | `/api/tests/{test_id}`          | Get questions for an existing test                                        |
| `GET`  | `/api/tests/{test_id}/attempts` | Get attempt history for a test                                            |

### Attempts

| Method    | Endpoint                                                       | Description                                                                                     |
| --------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `POST`  | `/api/attempts`                                              | Submit a completed test attempt                                                                 |
| `GET`   | `/api/attempts/{attempt_id}`                                 | Get full attempt detail                                                                         |
| `PATCH` | `/api/attempts/{attempt_id}/answers/{question_id}/watch-out` | Toggle watch-out flag                                                                           |
| `GET`   | `/api/user/attempts`                                         | Get all attempts for the current user (Supports`limit` and `offset` for infinite scrolling) |

### Bookmarks

| Method   | Endpoint                           | Description                                                         |
| -------- | ---------------------------------- | ------------------------------------------------------------------- |
| `GET`  | `/api/bookmarks`                 | List all bookmarks                                                  |
| `POST` | `/api/bookmarks/toggle`          | Add or remove a bookmark                                            |
| `GET`  | `/api/user/bookmarked-questions` | List bookmarked questions with source links mapped to analysis view |

### Revision

| Method     | Endpoint                        | Description          |
| ---------- | ------------------------------- | -------------------- |
| `GET`    | `/api/revision`               | List revision items  |
| `POST`   | `/api/revision`               | Add to revision      |
| `DELETE` | `/api/revision/{question_id}` | Remove from revision |

### Practice

| Method   | Endpoint                               | Description                                  |
| -------- | -------------------------------------- | -------------------------------------------- |
| `POST` | `/api/practice/generate`             | Start a new practice session                 |
| `POST` | `/api/practice/generate-more`        | Fetch more questions for an existing session |
| `POST` | `/api/practice/submit`               | Submit practice answers                      |
| `GET`  | `/api/practice/sessions`             | Get practice session history                 |
| `GET`  | `/api/practice/session/{session_id}` | Get session details                          |

### Mock Tests

| Method     | Endpoint                                 | Description                           |
| ---------- | ---------------------------------------- | ------------------------------------- |
| `GET`    | `/api/mock-tests`                      | List all mock tests with attempt info |
| `POST`   | `/api/mock-tests`                      | Ingest a mock test from JSON          |
| `POST`   | `/api/mock-tests/{mock_test_id}/start` | Start a mock test session             |
| `DELETE` | `/api/mock-tests/{mock_test_id}`       | Soft/hard delete a mock test          |

---

## 📥 Mock Test JSON Format

Paste the following structure into the **Ingest** panel on the Mock Tests page. (Internal fields like `score` and `user_added_explanation` should be omitted as they are populated automatically):

```json
{
  "subject": "Physics",
  "mock_name": "NEET 2023 Paper 1",
  "category": "NEET",
  "questions": [
    {
      "sub_subject": "Mechanics",
      "topic": "Kinematics",
      "sub_topic": "Projectile Motion",
      "question": "A ball is thrown horizontally...",
      "option_a": "10 m",
      "option_b": "20 m",
      "option_c": "30 m",
      "option_d": "40 m",
      "correct_answer": "b",
      "explanation": "Using s = ut + ½at²...",
      "source": "NEET",
      "asked_in": "NEET 2023"
    }
  ]
}
```

> Duplicate questions (same normalised text + sub-topic) are automatically detected and skipped.

---

## 🧠 Adaptive Scoring

Every question has a `score` field (default `60.00`). After each attempt the score is updated based on correctness — making it easy to surface difficult questions more often in future tests when filtering by difficulty.

---

## 📝 Notes

- **Infinite Scrolling**: The Attempted Tests page lazy-loads your history seamlessly using Intersection Observers and backend offset/limit pagination.
- **Smart Bookmarks**: Viewing a bookmarked question's source test automatically resolves to your most recent attempt's analysis page and scrolls/jumps right to that specific question.
- **Mock Test Deletion**: Deleting mock tests performs a soft-delete if attempt history exists (preserving your analytics), or a hard-delete if the test was never attempted.
- The app currently uses a **hardcoded `user_id = 1`** (the `guest` user). Multi-user auth can be added by replacing the hardcoded value with a proper authentication layer.
- Static assets are served from `/static/` which maps directly to the `frontend/` directory.
- The interactive API docs (Swagger UI) are available at **http://127.0.0.1:8000/docs**.

### Authentication configuration

Set a stable, private random `SESSION_SECRET` in the server environment before deployment. Generate one with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Use the same value on every worker. Changing it invalidates existing portal cookies. Render blueprints generate this value for new services. Configure existing services before rollout. Set `COOKIE_SECURE=1` behind an HTTPS proxy outside Render.

The Supabase URL, public anonymous key and PostgreSQL connection must reference the same project. The backend requires access to Supabase session records and the portal login table. Enable email confirmation and allow the site's `/login` and `/login?type=recovery` redirects. Recovery uses the Supabase implicit email flow. Rebuild the checked-in frontend with `npm run build` in `frontend-react` before deploying.

### Portal roles and release checks

Assign report reviewers using `PORTAL_MODERATOR_USER_IDS` and administrators using `PORTAL_ADMIN_USER_IDS`. Both accept comma-separated numeric IDs from the portal users table. Leave unset to grant no elevated privileges. Moderator permissions include reviewing and resolving reports and editing questions. Administrators can also retire a question and close its pending reports together. Study-plan membership is independent. Save server logs to retain the actor and record IDs of moderation actions.

Set the Supabase current-password requirement for password updates. The profile sends the current password to Supabase and verifies the signed-in identity. Keep a stable session secret and configure trusted proxies so IP limits use the actual client address. Request limits are per worker.

Run `python -m unittest test_portal_auth` and, under frontend-react, `node --test auth.test.mjs` and `npm run build`. The browser fixtures require Python Playwright, COMPANION_REACT_BUILD pointing at the dist directory and COMPANION_CHROMIUM pointing at an installed Chromium browser. The API integration script uses HTTPX, the application requirements and COMPANION_TEST_DSN pointing to an empty local PostgreSQL database named companion_test_* on 127.0.0.1. Use a separate disposable database for each schema suite. Apply database/mock_collections.sql once to new installations before using mock collections.

Before deployment, confirm the project's backup schedule and retention in Supabase and test restoring a backup into a separate database. Review dependency updates and run the regression suites before releasing.
