// ============================================================
// Test page — /tests/{test_id}?[attemptId=X&mode=analysis]
//
// Two modes of operation:
//
//  NORMAL (no mode param)
//    - Fetches questions from GET /api/tests/{test_id}
//    - User takes the test, submits → POST /api/attempts
//    - On success, redirects to /analysis/{attempt_id}
//
//  ANALYSIS (mode=analysis&attemptId=X in URL)
//    - Fetches questions from GET /api/tests/{test_id}
//    - Fetches saved answers from GET /api/attempts/{attempt_id}
//    - Pre-populates state arrays; marks as submitted
//    - Shows filters, Re-attempt toggle, Back to Report button
//    - Re-attempt mode lets the user guess again into reattemptAnswers[]
//      without overwriting the persisted answers
// ============================================================

const OPTION_KEYS = ["a", "b", "c", "d"];

const MARKS_CORRECT   =  2;
const MARKS_INCORRECT = -0.5;
const CUTOFF_PERCENT  =  0.7;

// ------------------------------------------------------------
// State
// ------------------------------------------------------------

let questions         = [];
let userAnswers       = [];     // original answers (null | 'a'|'b'|'c'|'d')
let reattemptAnswers  = [];     // re-attempt answers (null when not tried yet)
let reviewStatus      = [];     // current toggle state
let everMarked        = [];     // true if ever marked review (one-way)
let isWatchOut        = [];
let bookmarkStatus    = [];
let visitedStatus     = [];
let questionTimeSpent = [];

let currentIdx        = 0;
let currentLang       = "en";
let activeSectionName = null;
let sectionMap        = {};
let mode              = "test"; // 'quiz' | 'test'
let activeMode        = "normal"; // 'normal' | 'analysis'
let submitted         = false;
let reviewFilter      = "all";
let isReattemptActive = false;

let totalTimerSeconds = 0;
let mainTimerInterval = null;
let qTimerInterval    = null;

// From URL
let testId           = null;
let currentAttemptNo = 1;
let attemptId        = null;   // set after submit; or from URL in analysis mode
let startedAt        = null;

// ------------------------------------------------------------
// DOM references
// ------------------------------------------------------------

const mainPortal      = document.getElementById("main-portal");
const analysisFilters = document.getElementById("analysis-filters");

const quizModeBtn  = document.getElementById("quiz-mode-btn");
const testModeBtn  = document.getElementById("test-mode-btn");
const timerDisplay = document.getElementById("timer-display");

const qNumDisplay      = document.getElementById("q-num-display");
const qModeTag         = document.getElementById("q-mode-tag");
const questionText     = document.getElementById("question-text");
const optionsContainer = document.getElementById("options-container");
const timeSpentTag     = document.getElementById("time-spent-tag");
const meaningCard      = document.getElementById("meaning-card");
const expContent       = document.getElementById("exp-content");

const userNotesCard    = document.getElementById("user-notes-card");
const addNoteBtn       = document.getElementById("add-note-btn");
const userNoteContainer = document.getElementById("user-note-container");
const userNoteEditMode = document.getElementById("user-note-edit-mode");
const userNoteTextarea = document.getElementById("user-note-textarea");
const cancelNoteBtn    = document.getElementById("cancel-note-btn");
const saveNoteBtn      = document.getElementById("save-note-btn");
const userNoteDisplayMode = document.getElementById("user-note-display-mode");
const editNoteBtn      = document.getElementById("edit-note-btn");
const deleteNoteBtn    = document.getElementById("delete-note-btn");
const userNoteText     = document.getElementById("user-note-text");
const userNoteTimestamp = document.getElementById("user-note-timestamp");

const prevBtn        = document.getElementById("prev-btn");
const nextBtn        = document.getElementById("next-btn");
const clearBtn       = document.getElementById("clear-btn");
const reviewBtn      = document.getElementById("review-btn");
const bookmarkBtn    = document.getElementById("bookmark-btn");
const watchOutBtn    = document.getElementById("watch-out-btn");
const rateBtn        = document.getElementById("rate-btn");
const reportBtn      = document.getElementById("report-btn");
const pauseBtn       = document.getElementById("pause-btn");
const fullscreenBtn  = document.getElementById("fullscreen-btn");
const pauseOverlay   = document.getElementById("pause-overlay");
const resumeBtn      = document.getElementById("resume-btn");
const ratingPanel    = document.getElementById("rating-panel");
const ratingSlider   = document.getElementById("rating-slider");
const ratingValueDisplay = document.getElementById("rating-value-display");
const saveRatingBtn  = document.getElementById("save-rating-btn");
const submitBtn      = document.getElementById("submit-paper-btn");
const generateMoreBtn = document.getElementById("generate-more-btn");
const backReportBtn  = document.getElementById("back-report-btn");
const backHomeBtn    = document.getElementById("back-home-btn");
const reattemptBox   = document.getElementById("reattempt-box");
const reattemptSwitch = document.getElementById("reattempt-switch");

const correctCntEl     = document.getElementById("correct-cnt");
const incorrectCntEl   = document.getElementById("incorrect-cnt");
const reviewCntEl      = document.getElementById("review-cnt");
const unattemptedCntEl = document.getElementById("unattempted-cnt");
const paletteContainer = document.getElementById("palette-container");

// ============================================================
// URL helpers
// ============================================================

function getTestIdFromUrl() {
  const parts = window.location.pathname.split("/").filter(Boolean);
  return parts.length >= 2 ? parts[1] : null;
}

function getUrlParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}

function setAttemptNoInUrl(n) {
  const url = new URL(window.location.href);
  url.searchParams.set("attemptNo", n);
  history.replaceState(null, "", url.toString());
}

// ============================================================
// Init
// ============================================================

async function init() {
  const urlParams = new URLSearchParams(window.location.search);
  testId = getTestIdFromUrl();
  const attemptNoStr = urlParams.get("attemptNo");

  if (!testId) { redirectHome("Invalid test URL."); return; }

  let testData;
  try {
    const sectionParam = urlParams.get("section");
    const fetchUrl = `/api/tests/${testId}` + (sectionParam ? `?section=${encodeURIComponent(sectionParam)}` : "");
    const res = await fetch(fetchUrl);
    if (!res.ok) throw new Error("Failed to fetch test data");
    testData = await res.json();
    
    if (!testData.isMockTest) {
      quizModeBtn.style.display = "none";
    }
  } catch (err) {
    redirectHome("Could not load this test.");
    return;
  }

  const modeParam    = getUrlParam("mode");
  const attemptParam = getUrlParam("attemptId");

  if (modeParam === "analysis" && attemptParam) {
    // ANALYSIS MODE — load existing attempt
    await initAnalysisMode(attemptParam, testData);
  } else {
    // NORMAL MODE — fresh or retake
    await initNormalMode(testData);
  }
}

// ── Normal mode ───────────────────────────────────────────────

async function initNormalMode(fetchedData) {
  activeMode = "normal";

  // Use the test data fetched in init()
  if (!fetchedData) {
    redirectHome("Could not load this test.");
    return;
  }

  questions = fetchedData.questions;
  if (!Array.isArray(questions) || questions.length === 0) {
    redirectHome("This test has no questions.");
    return;
  }

  currentAttemptNo = fetchedData.nextAttemptNo;
  setAttemptNoInUrl(currentAttemptNo);

  initStateArrays();
  setupSections();
  startedAt = new Date().toISOString();

  const testTitle = fetchedData.testName ? fetchedData.testName : "Practice Test";
  document.getElementById("test-title").textContent = testTitle;

  await fetchExistingBookmarks();
  wireEvents();
  startTimers();
  
  const isPractice = getUrlParam("practice") === "true";
  if (isPractice) {
    generateMoreBtn.style.display = "block";
  }
  
  loadQuestion();
}

// ── Analysis mode ─────────────────────────────────────────────

async function initAnalysisMode(attemptParamId, questionsData) {
  activeMode = "analysis";
  attemptId  = attemptParamId;

  // Fetch saved attempt
  let attemptData;
  try {
    const aRes = await fetch(`/api/attempts/${attemptId}`);
    if (!aRes.ok) throw new Error("Load failed");
    attemptData   = await aRes.json();
  } catch (err) {
    redirectHome("Could not load the test or attempt.");
    return;
  }

  questions = questionsData.questions;
  if (!Array.isArray(questions) || questions.length === 0) {
    redirectHome("This test has no questions.");
    return;
  }

  // If this attempt was for a specific section, filter questions to only that section!
  if (attemptData.sectionName) {
    const secQs = questions.filter(q => q.sectionName === attemptData.sectionName);
    if (secQs.length > 0) {
      questions = secQs;
    }
  } else if (attemptData.answers && attemptData.answers.length > 0 && attemptData.answers.length < questions.length) {
    const ansQIds = new Set(attemptData.answers.map(a => a.questionId));
    const matchingQs = questions.filter(q => ansQIds.has(q.questionId));
    if (matchingQs.length === attemptData.answers.length) {
      questions = matchingQs;
    }
  }

  initStateArrays();
  setupSections();

  // Build question_id → index map for fast lookup
  const qIdxMap = {};
  questions.forEach((q, i) => {
    qIdxMap[q.questionId] = i;
  });

  // Populate state from saved attempt
  attemptData.answers.forEach((ans) => {
    const idx = qIdxMap[ans.questionId];
    if (idx === undefined) return;
    userAnswers[idx]       = ans.selectedAnswer;
    everMarked[idx]        = ans.wasMarkedReview;
    isWatchOut[idx]        = ans.isWatchOut;
    questionTimeSpent[idx] = ans.timeSpentSeconds;
  });

  submitted = true;

  let testTitle = questionsData.testName ? questionsData.testName : "Practice Test";
  const secName = attemptData.sectionName || (questions.length > 0 && questions[0].sectionName && questions.every(q => q.sectionName === questions[0].sectionName) ? questions[0].sectionName : null);
  if (secName && !testTitle.includes(secName)) {
    testTitle += ` [${secName}]`;
  }
  document.getElementById("test-title").textContent = testTitle;

  qModeTag.textContent = "Analysis Mode";

  // Show analysis UI, hide normal-test UI
  document.body.classList.add("analysis-mode");
  document.getElementById("mode-toggle").style.display = "none";
  analysisFilters.style.display  = "flex";
  reattemptBox.style.display     = "flex";
  reviewBtn.style.display        = "none";
  submitBtn.style.display        = "none";
  if (pauseBtn) pauseBtn.style.display = "none";
  backReportBtn.style.display    = "inline-block";
  backHomeBtn.style.display      = "none";

  // Back to Report button
  backReportBtn.addEventListener("click", () => {
    window.location.href = `/analysis/${attemptId}`;
  });

  await fetchExistingBookmarks();
  wireEvents();
  // No timers in analysis mode
  timerDisplay.textContent = "Analysis";
  loadQuestion();
}

// ── Shared init ───────────────────────────────────────────────

function initStateArrays() {
  userAnswers       = new Array(questions.length).fill(null);
  reattemptAnswers  = new Array(questions.length).fill(null);
  reviewStatus      = new Array(questions.length).fill(false);
  everMarked        = new Array(questions.length).fill(false);
  isWatchOut        = new Array(questions.length).fill(false);
  bookmarkStatus    = new Array(questions.length).fill(false);
  visitedStatus     = new Array(questions.length).fill(false);
  questionTimeSpent = new Array(questions.length).fill(0);
  
  const targetQId = getUrlParam("qId");
  let targetIdx = 0;
  if (targetQId) {
    const found = questions.findIndex(q => q.questionId === targetQId);
    if (found !== -1) targetIdx = found;
  }
  currentIdx = targetIdx;
}

function appendStateArrays(count) {
  userAnswers       = userAnswers.concat(new Array(count).fill(null));
  reattemptAnswers  = reattemptAnswers.concat(new Array(count).fill(null));
  reviewStatus      = reviewStatus.concat(new Array(count).fill(false));
  everMarked        = everMarked.concat(new Array(count).fill(false));
  isWatchOut        = isWatchOut.concat(new Array(count).fill(false));
  bookmarkStatus    = bookmarkStatus.concat(new Array(count).fill(false));
  visitedStatus     = visitedStatus.concat(new Array(count).fill(false));
  questionTimeSpent = questionTimeSpent.concat(new Array(count).fill(0));
}

function redirectHome(msg) {
  alert(msg + " Redirecting to Home.");
  window.location.href = "/";
}

// ============================================================
// Bookmark pre-population
// ============================================================

async function fetchExistingBookmarks() {
  try {
    const res = await fetch("/api/bookmarks?user_id=1");
    if (!res.ok) return;
    const data = await res.json();
    const ids  = new Set(data.bookmarks.map((b) => b.questionId));
    const indices = activeSectionName && sectionMap[activeSectionName] 
    ? sectionMap[activeSectionName] 
    : questions.map((_, idx) => idx);

  indices.forEach((i, pos) => {
    const q = questions[i]; bookmarkStatus[i] = ids.has(q.questionId); });
  } catch (err) {
    console.warn("Could not fetch bookmarks:", err);
  }
}

// ============================================================
// Event wiring
// ============================================================

function wireEvents() {
  quizModeBtn.addEventListener("click", () => setMode("quiz"));
  testModeBtn.addEventListener("click", () => setMode("test"));

  prevBtn.addEventListener("click", () => navigateQuestion(-1));
  nextBtn.addEventListener("click", () => navigateQuestion(1));
  clearBtn.addEventListener("click", () => {
    if (activeMode === "analysis") {
      if (!isReattemptActive) return;
      reattemptAnswers[currentIdx] = null;
    } else {
      if (submitted) return;
      userAnswers[currentIdx] = null;
    }
    loadQuestion();
  });
  
  if (generateMoreBtn) {
    generateMoreBtn.addEventListener("click", generateMoreQuestions);
  }

  reviewBtn.addEventListener("click", toggleReview);
  bookmarkBtn.addEventListener("click", toggleBookmark);
  watchOutBtn.addEventListener("click", toggleWatchOut);
  submitBtn.addEventListener("click", confirmSubmit);
  backHomeBtn.addEventListener("click", () => (window.location.href = "/"));
  reattemptSwitch.addEventListener("change", toggleReattemptMode);

  if (fullscreenBtn) {
    fullscreenBtn.addEventListener("click", () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(err => {
          console.error(`Error attempting to enable fullscreen: ${err.message}`);
        });
      } else {
        document.exitFullscreen();
      }
    });
  }

  document.querySelectorAll(".filter-chip").forEach((chip) => {
    chip.addEventListener("click", () => setReviewFilter(chip.dataset.filter, chip));
  });

  addNoteBtn.addEventListener("click", () => {
    addNoteBtn.style.display = "none";
    userNotesCard.style.display = "block";
    userNoteContainer.style.display = "block";
    userNoteEditMode.style.display = "block";
    userNoteDisplayMode.style.display = "none";
    userNoteTextarea.value = "";
    userNoteTextarea.focus();
  });

  editNoteBtn.addEventListener("click", () => {
    userNoteEditMode.style.display = "block";
    userNoteDisplayMode.style.display = "none";
    userNoteTextarea.value = questions[currentIdx].userAddedExplanation || "";
    userNoteTextarea.focus();
  });

  cancelNoteBtn.addEventListener("click", () => {
    const q = questions[currentIdx];
    if (q.userAddedExplanation) {
      userNoteEditMode.style.display = "none";
      userNoteDisplayMode.style.display = "block";
    } else {
      userNotesCard.style.display = "none";
      userNoteContainer.style.display = "none";
      addNoteBtn.style.display = "block";
    }
  });

  saveNoteBtn.addEventListener("click", async () => {
    const text = userNoteTextarea.value.trim();
    if (!text) return;
    
    saveNoteBtn.disabled = true;
    saveNoteBtn.textContent = "Saving...";
    
    const q = questions[currentIdx];
    try {
      const res = await fetch(`/api/questions/${q.questionId}/notes`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userAddedExplanation: text })
      });
      if (res.ok) {
        q.userAddedExplanation = text;
        q.userAddedExplanationUpdatedAt = new Date().toISOString();
        loadQuestion();
      } else {
        alert('Failed to save note. Please try again.');
      }
    } catch (err) {
      console.error("Failed to save note:", err);
    } finally {
      saveNoteBtn.disabled = false;
      saveNoteBtn.textContent = "Save Note";
    }
  });

  deleteNoteBtn.addEventListener("click", async () => {
    if (!confirm("Are you sure you want to delete this note?")) return;
    
    const q = questions[currentIdx];
    try {
      const res = await fetch(`/api/questions/${q.questionId}/notes`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userAddedExplanation: null })
      });
      if (res.ok) {
        q.userAddedExplanation = null;
        q.userAddedExplanationUpdatedAt = null;
        loadQuestion();
      }
    } catch (err) {
      console.error("Failed to delete note:", err);
    }
  });

  reportBtn?.addEventListener("click", () => {
    if (window.showReportModal && !questions[currentIdx].isReported) {
      window.showReportModal(questions[currentIdx].questionId);
    }
  });

  window.onReportSubmitted = (questionId) => {
    const q = questions.find(q => q.questionId === questionId);
    if (q) {
      q.isReported = true;
      if (questions[currentIdx].questionId === questionId) {
        loadQuestion();
      }
    }
  };

  rateBtn.addEventListener("click", () => {
    if (ratingPanel.style.display === "flex") {
      ratingPanel.style.display = "none";
    } else {
      const q = questions[currentIdx];
      ratingPanel.style.display = "flex";
      ratingSlider.value = q.userGivenRating || 15;
      ratingValueDisplay.textContent = ratingSlider.value;
    }
  });

  ratingSlider.addEventListener("input", (e) => {
    ratingValueDisplay.textContent = e.target.value;
  });

  document.addEventListener("click", (e) => {
    if (ratingPanel.style.display === "flex" && 
        !ratingPanel.contains(e.target) && 
        !rateBtn.contains(e.target)) {
      ratingPanel.style.display = "none";
    }
  });

  saveRatingBtn.addEventListener("click", async () => {
    const rating = parseInt(ratingSlider.value, 10);
    const q = questions[currentIdx];
    
    saveRatingBtn.disabled = true;
    saveRatingBtn.textContent = "Saving...";
    
    try {
      const res = await fetch(`/api/questions/${q.questionId}/rating`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userGivenRating: rating })
      });
      if (res.ok) {
        q.userGivenRating = rating;
        q.userGivenRatingUpdatedAt = new Date().toISOString();
        ratingPanel.style.display = "none";
        loadQuestion();
      }
    } catch (err) {
      console.error("Failed to save rating:", err);
    } finally {
      saveRatingBtn.disabled = false;
      saveRatingBtn.textContent = "Save";
    }
  });
}

// ============================================================
// Timers (only in normal mode)
// ============================================================

function startTimers() {
  clearInterval(mainTimerInterval);
  clearInterval(qTimerInterval);

  mainTimerInterval = setInterval(() => {
    totalTimerSeconds++;
    timerDisplay.textContent = formatHMS(totalTimerSeconds);
  }, 1000);

  qTimerInterval = setInterval(() => {
    if (!submitted) {
      questionTimeSpent[currentIdx]++;
      timeSpentTag.textContent =
        `Time spent on this question: ${questionTimeSpent[currentIdx]}s`;
    }
  }, 1000);
}

function stopTimers() {
  clearInterval(mainTimerInterval);
  clearInterval(qTimerInterval);
}

if (pauseBtn && resumeBtn && pauseOverlay) {
  pauseBtn.addEventListener("click", () => {
    // Don't allow pausing after the test has been submitted
    if (submitted) return;
    stopTimers();
    pauseOverlay.style.display = "flex";
  });
  
  resumeBtn.addEventListener("click", () => {
    if (activeMode !== "analysis") {
      startTimers();
    }
    pauseOverlay.style.display = "none";
  });
}

function formatHMS(totalSeconds) {
  const h = String(Math.floor(totalSeconds / 3600)).padStart(2, "0");
  const m = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
  const s = String(totalSeconds % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

// ============================================================
// Mode toggle (quiz / test — only in normal mode)
// ============================================================

function setMode(newMode) {
  mode = newMode;
  quizModeBtn.classList.toggle("active", mode === "quiz");
  testModeBtn.classList.toggle("active", mode === "test");
  qModeTag.textContent =
    mode === "quiz" ? "Quiz Mode (Instant Feedback)" : "Test Mode (Feedback at End)";
  loadQuestion();
}

// ============================================================
// Rendering helpers — polymorphic JSON question support
// ============================================================

/**
 * Renders q.contentJson into the given DOM element.
 * Falls back to q.question (legacy flat string) if no JSON.
 */
function renderQuestionContent(el, q) {
  el.innerHTML = "";
  const c = (currentLang === "hi" && q.contentJsonHi) ? q.contentJsonHi : q.contentJson;

  if (!c) {
    // Legacy fallback
    el.textContent = q.question || "";
    return;
  }

  // Universal block-based format: [{ type: "html", content: "..." }, ...]
  if (Array.isArray(c)) {
    c.forEach(block => {
      if (block.type === "html") {
        const div = document.createElement("div");
        div.className = "q-html-block";
        div.innerHTML = DOMPurify.sanitize(block.content || "");
        el.appendChild(div);
      } else if (block.type === "image") {
        const img = document.createElement("img");
        img.src = block.url;
        img.className = "q-img-block";
        el.appendChild(img);
      } else {
        const p = document.createElement("p");
        p.textContent = block.content || block.text || "";
        el.appendChild(p);
      }
    });
    return;
  }

  const type = q.questionType || "standard";

  if (type === "standard") {
    if (c.html) {
      const div = document.createElement("div");
      div.className = "q-html-block";
      div.innerHTML = DOMPurify.sanitize(c.html);
      el.appendChild(div);
      return;
    }
    const raw = c.text || q.question || "";
    if (/<[a-z][\s\S]*>/i.test(raw)) {
      const div = document.createElement("div");
      div.className = "q-html-block";
      div.innerHTML = DOMPurify.sanitize(raw);
      el.appendChild(div);
    } else {
      raw.split("\n\n").forEach(para => {
        const p = document.createElement("p");
        para.split("\n").forEach((line, i) => {
          if (i > 0) p.appendChild(document.createElement("br"));
          p.appendChild(document.createTextNode(line));
        });
        el.appendChild(p);
      });
    }

  } else if (type === "statement_evaluation") {
    if (c.preamble) {
      const pre = document.createElement("p");
      pre.className = "q-preamble";
      pre.textContent = c.preamble;
      el.appendChild(pre);
    }
    if (Array.isArray(c.statements)) {
      const ol = document.createElement("ol");
      ol.className = "q-statements";
      c.statements.forEach(s => {
        const li = document.createElement("li");
        li.textContent = s.text;
        ol.appendChild(li);
      });
      el.appendChild(ol);
    }
    const subQ = c.sub_question || c.text;
    if (subQ) {
      const sq = document.createElement("p");
      sq.className = "q-sub-question";
      sq.textContent = subQ;
      el.appendChild(sq);
    }

  } else if (type === "match_columns") {
    if (c.text) {
      const pre = document.createElement("p");
      pre.className = "q-preamble";
      pre.textContent = c.text;
      el.appendChild(pre);
    }
    const td = c.table_data;
    if (td) {
      const table = document.createElement("table");
      table.className = "q-match-table";
      const thead = document.createElement("thead");
      thead.innerHTML = `<tr><th>Column A</th><th>Column B</th></tr>`;
      table.appendChild(thead);
      const tbody = document.createElement("tbody");
      const colA = td.column_a || [];
      const colB = td.column_b || [];
      const rows = Math.max(colA.length, colB.length);
      for (let i = 0; i < rows; i++) {
        const tr = document.createElement("tr");
        const tdA = document.createElement("td");
        tdA.textContent = colA[i] ? `${colA[i].id}. ${colA[i].text}` : "";
        const tdB = document.createElement("td");
        tdB.textContent = colB[i] ? `${colB[i].id}. ${colB[i].text}` : "";
        tr.appendChild(tdA);
        tr.appendChild(tdB);
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      el.appendChild(table);
    }

  } else if (type === "assertion_reason") {
    if (c.preamble) {
      const pre = document.createElement("p");
      pre.className = "q-preamble";
      pre.textContent = c.preamble;
      el.appendChild(pre);
    }
    [["Assertion (A)", c.assertion], ["Reason (R)", c.reason]].forEach(([label, text]) => {
      if (!text) return;
      const p = document.createElement("p");
      p.className = "q-ar-block";
      p.innerHTML = `<strong>${label}:</strong> ${text}`;
      el.appendChild(p);
    });

  } else if (type === "sequence_arrangement") {
    if (c.preamble) {
      const pre = document.createElement("p");
      pre.className = "q-preamble";
      pre.textContent = c.preamble;
      el.appendChild(pre);
    }
    if (Array.isArray(c.items)) {
      const ol = document.createElement("ol");
      ol.className = "q-statements";
      c.items.forEach(item => {
        const li = document.createElement("li");
        li.textContent = item.text;
        ol.appendChild(li);
      });
      el.appendChild(ol);
    }
    if (c.sub_question) {
      const sq = document.createElement("p");
      sq.className = "q-sub-question";
      sq.textContent = c.sub_question;
      el.appendChild(sq);
    }

  } else if (type === "comprehension") {
    if (c.passage) {
      const box = document.createElement("div");
      box.className = "q-passage-box";
      box.textContent = c.passage;
      el.appendChild(box);
    }
    if (c.question) {
      const p = document.createElement("p");
      p.className = "q-sub-question";
      p.textContent = c.question;
      el.appendChild(p);
    }

  } else {
    // Unknown type — best effort
    el.textContent = c.text || q.question || JSON.stringify(c);
  }
}

/**
 * Renders options into optionsContainer.
 * Prefers q.optionsJson; falls back to legacy optionA/B/C/D.
 */
function renderOptions(q, effectiveAnswer, showFeedback) {
  optionsContainer.innerHTML = "";

  // Build a unified list: [{id, text, html, image}]
  let opts = [];
  const rawOpts = (currentLang === "hi" && Array.isArray(q.optionsJsonHi) && q.optionsJsonHi.length)
    ? q.optionsJsonHi
    : q.optionsJson;
  if (Array.isArray(rawOpts) && rawOpts.length) {
    opts = rawOpts.map(o => ({
      id: o.id,
      text: o.text || "",
      html: o.html || "",
      image: o.image || ""
    }));
  } else {
    OPTION_KEYS.forEach(key => {
      const t = q[`option${key.toUpperCase()}`];
      if (t) opts.push({ id: key, text: t, html: "", image: "" });
    });
  }

  opts.forEach(opt => {
    const btn = document.createElement("button");
    btn.className   = "option-btn";

    const labelSpan = document.createElement("span");
    labelSpan.className = "opt-label";
    labelSpan.textContent = `${opt.id}) `;
    btn.appendChild(labelSpan);

    if (opt.image) {
      const img = document.createElement("img");
      img.src = opt.image;
      img.className = "opt-img";
      btn.appendChild(img);
    } else {
      const textSpan = document.createElement("span");
      textSpan.className = "opt-text";
      if (opt.html && /<[a-z][\s\S]*>/i.test(opt.html)) {
        textSpan.innerHTML = DOMPurify.sanitize(opt.html);
      } else {
        textSpan.textContent = opt.html || opt.text || "";
      }
      btn.appendChild(textSpan);
    }

    if (effectiveAnswer === opt.id) btn.classList.add("selected");

    if (showFeedback) {
      btn.disabled = true;
      if (opt.id === q.correctAnswer)                            btn.classList.add("correct-show");
      if (effectiveAnswer === opt.id && opt.id !== q.correctAnswer) btn.classList.add("incorrect-show");
    }

    if (activeMode === "analysis" && isReattemptActive && reattemptAnswers[currentIdx] === null) {
      btn.disabled = false;
    }
    if (q.isActive === false) btn.disabled = true;

    btn.addEventListener("click", () => selectAnswer(opt.id));
    optionsContainer.appendChild(btn);
  });
}

/**
 * Renders explanation blocks into expContent.
 * Supports explanationJson array with 'text' and 'table' types.
 * Falls back to q.explanation (legacy flat string).
 */
function renderExplanation(q) {
  expContent.innerHTML = "";

  const blocks = q.explanationJson;
  if (Array.isArray(blocks) && blocks.length) {
    blocks.forEach(block => {
      if (block.type === "html") {
        const div = document.createElement("div");
        div.className = "exp-html-block";
        div.innerHTML = DOMPurify.sanitize(block.content);
        expContent.appendChild(div);

      } else if (block.type === "text") {
        const div = document.createElement("div");
        div.className = "exp-text-block markdown-body";
        div.innerHTML = DOMPurify.sanitize(marked.parse(block.content));
        expContent.appendChild(div);

      } else if (block.type === "table") {
        const table = document.createElement("table");
        table.className = "exp-table";
        if (Array.isArray(block.headers)) {
          const thead = document.createElement("thead");
          const tr = document.createElement("tr");
          block.headers.forEach(h => {
            const th = document.createElement("th");
            th.textContent = h;
            tr.appendChild(th);
          });
          thead.appendChild(tr);
          table.appendChild(thead);
        }
        if (Array.isArray(block.rows)) {
          const tbody = document.createElement("tbody");
          block.rows.forEach(row => {
            const tr = document.createElement("tr");
            row.forEach(cell => {
              const td = document.createElement("td");
              td.textContent = cell;
              tr.appendChild(td);
            });
            tbody.appendChild(tr);
          });
          table.appendChild(tbody);
        }
        expContent.appendChild(table);
      } else if (block.type === "image" && block.url) {
        const img = document.createElement("img");
        img.src = block.url;
        img.className = "exp-image";
        img.style.maxWidth = "100%";
        img.style.margin = "8px 0";
        expContent.appendChild(img);
      }
    });
  } else if (q.explanation) {
    const div = document.createElement("div");
    div.className = "exp-text-block markdown-body";
    div.innerHTML = DOMPurify.sanitize(marked.parse(q.explanation));
    expContent.appendChild(div);
  }

  if (window.renderMath) window.renderMath(expContent);
}

// ============================================================
// Rendering
// ============================================================

function loadQuestion() {
  const q = questions[currentIdx];

  qNumDisplay.textContent = `Question ${currentIdx + 1} of ${questions.length}`;
  renderQuestionContent(questionText, q);

  const askedInTag = document.getElementById("q-asked-in-tag");
  if (q.askedIn) {
    askedInTag.textContent = `Asked In: ${q.askedIn}`;
    askedInTag.style.display = "inline-block";
  } else {
    askedInTag.style.display = "none";
  }

  if (!submitted && activeMode !== "analysis") {
    visitedStatus[currentIdx] = true;
  }
  timeSpentTag.textContent =
    `Time spent on this question: ${questionTimeSpent[currentIdx]}s`;

  optionsContainer.innerHTML = "";

  // In analysis mode + reattempt ON → use reattemptAnswers
  // otherwise → use userAnswers
  const effectiveAnswer = (activeMode === "analysis" && isReattemptActive)
    ? reattemptAnswers[currentIdx]
    : userAnswers[currentIdx];

  // Show feedback if:
  //  - submitted (normal mode) OR
  //  - analysis mode AND (reattempt OFF OR reattempt answer filled)
  const showFeedback =
    (activeMode === "normal" && (submitted || (mode === "quiz" && effectiveAnswer !== null))) ||
    (activeMode === "analysis" && (!isReattemptActive || effectiveAnswer !== null));

  renderOptions(q, effectiveAnswer, showFeedback);

  // Explanation card
  const hasExplanation = Array.isArray(q.explanationJson) ? q.explanationJson.length > 0 : !!q.explanation;
  if (showFeedback && hasExplanation) {
    meaningCard.style.display = "block";
    renderExplanation(q);
    
    if (activeMode === "analysis") {
      if (q.userAddedExplanation) {
        addNoteBtn.style.display = "none";
        userNotesCard.style.display = "block";
        userNoteContainer.style.display = "block";
        userNoteEditMode.style.display = "none";
        userNoteDisplayMode.style.display = "block";
        
        userNoteText.textContent = q.userAddedExplanation;
        
        let dateStr = '';
        if (q.userAddedExplanationUpdatedAt) {
           const d = new Date(q.userAddedExplanationUpdatedAt);
           dateStr = `Last edited: ${d.toLocaleString()}`;
        }
        userNoteTimestamp.textContent = dateStr;
      } else {
        addNoteBtn.style.display = "block";
        userNotesCard.style.display = "none";
      }
    } else {
      addNoteBtn.style.display = "none";
      userNotesCard.style.display = "none";
    }
  } else {
    meaningCard.style.display = "none";
    userNotesCard.style.display = "none";
  }

  // Button states
  reviewBtn.textContent = reviewStatus[currentIdx] ? "Unmark Review" : "Mark for Review";
  reviewBtn.classList.toggle("marked", reviewStatus[currentIdx]);

  bookmarkBtn.textContent = bookmarkStatus[currentIdx] ? "★ Bookmarked" : "★ Bookmark";
  bookmarkBtn.classList.toggle("active", bookmarkStatus[currentIdx]);

  watchOutBtn.textContent = isWatchOut[currentIdx] ? "⚠ Watching" : "⚠ Watch Out";
  watchOutBtn.classList.toggle("active", isWatchOut[currentIdx]);

  const r = q.userGivenRating;
  if (r) {
    rateBtn.innerHTML = `&#11088; ${r}/100`;
    rateBtn.classList.add("active");
  } else {
    rateBtn.innerHTML = `&#11088; Rate`;
    rateBtn.classList.remove("active");
  }

  if (q.isActive === false) {
    reportBtn.style.display = "none";
  } else {
    reportBtn.style.display = "inline-block";
    if (q.isReported) {
      reportBtn.textContent = "🚩 Reported";
      reportBtn.classList.add("reported");
      reportBtn.disabled = true;
    } else {
      reportBtn.textContent = "🚩 Report";
      reportBtn.classList.remove("reported");
      reportBtn.disabled = false;
    }
  }

  ratingPanel.style.display = "none";

  prevBtn.disabled = currentIdx === 0;
  nextBtn.disabled = currentIdx === questions.length - 1;

  if (clearBtn) {
    const canClear = (activeMode === "normal" && !submitted) || (activeMode === "analysis" && isReattemptActive);
    clearBtn.style.display = canClear ? "inline-block" : "none";
  }

  // Wire the Hand Pick "+" button to open the modal for this question
  const hpAddBtn = document.getElementById("hp-add-btn");
  if (hpAddBtn && q && q.questionId) {
    hpAddBtn.onclick = () => {
      if (typeof HandPickModal !== 'undefined') HandPickModal.open(q.questionId);
    };
  }

  renderPalette();
  if (window.renderMath) window.renderMath();
}

function selectAnswer(key) {
  if (activeMode === "analysis") {
    if (!isReattemptActive) return; // locked in normal analysis view
    if (reattemptAnswers[currentIdx] !== null) return; // already answered in reattempt
    reattemptAnswers[currentIdx] = key;
  } else {
    if (submitted) return;
    userAnswers[currentIdx] = key;
  }
  loadQuestion();
}

// ============================================================
// Re-attempt mode (analysis mode only)
// ============================================================

function toggleReattemptMode() {
  isReattemptActive = reattemptSwitch.checked;
  if (isReattemptActive) {
    // Clear reattempt answer for current question so user can try again
    reattemptAnswers[currentIdx] = null;
  }
  loadQuestion();
}

// ============================================================
// Flags
// ============================================================

function toggleReview() {
  if (submitted || activeMode === "analysis") return;
  reviewStatus[currentIdx] = !reviewStatus[currentIdx];
  if (reviewStatus[currentIdx]) everMarked[currentIdx] = true;
  loadQuestion();
}

async function toggleWatchOut() {
  isWatchOut[currentIdx] = !isWatchOut[currentIdx];

  if (attemptId !== null) {
    await patchWatchOut(currentIdx);
  }

  loadQuestion();
}

async function patchWatchOut(idx) {
  const questionId = questions[idx].questionId;
  try {
    const res = await fetch(
      `/api/attempts/${attemptId}/answers/${questionId}/watch-out`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isWatchOut: isWatchOut[idx] }),
      }
    );
    if (!res.ok) console.error(`Watch-out PATCH failed: ${res.status}`);
  } catch (err) {
    console.error("Watch-out PATCH error:", err);
  }
}

async function toggleBookmark() {
  const questionId = questions[currentIdx].questionId;
  try {
    const res = await fetch("/api/bookmarks/toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questionId, userId: 1, testId: testId }),
    });
    if (!res.ok) throw new Error(`Bookmark failed: ${res.status}`);
    const data = await res.json();
    bookmarkStatus[currentIdx] = data.bookmarked;
  } catch (err) {
    console.error("Bookmark toggle error:", err);
  }
  loadQuestion();
}

// ============================================================
// Navigation
// ============================================================

function navigateQuestion(step) {
  if (reviewFilter !== "all") {
    let nextIdx = currentIdx + step;
    while (nextIdx >= 0 && nextIdx < questions.length) {
      if (matchesFilter(nextIdx, reviewFilter)) {
        currentIdx = nextIdx;
        loadQuestion();
        return;
      }
      nextIdx += step;
    }
    return;
  }

  currentIdx = Math.max(0, Math.min(questions.length - 1, currentIdx + step));
  loadQuestion();
}

function jumpToQuestion(idx) {
  const targetSec = questions[idx] && questions[idx].sectionName;
  if (targetSec && targetSec !== activeSectionName) {
    activeSectionName = targetSec;
    const buttons = document.querySelectorAll(".section-tab-btn");
    buttons.forEach(btn => {
      btn.classList.toggle("active", btn.textContent === targetSec);
    });
  }
  currentIdx = idx;
  loadQuestion();
}

function matchesFilter(idx, filter) {
  const answer      = userAnswers[idx];
  const isAttempted = answer !== null;
  const isCorrect   = isAttempted && answer === questions[idx].correctAnswer;

  if (filter === "correct")     return isCorrect;
  if (filter === "incorrect")   return isAttempted && !isCorrect;
  if (filter === "unattempted") return !isAttempted;
  if (filter === "watchout")    return isWatchOut[idx];
  return true;
}

function setReviewFilter(filter, chipEl) {
  reviewFilter = filter;
  document.querySelectorAll(".filter-chip").forEach((c) => c.classList.remove("active"));
  chipEl.classList.add("active");

  for (let i = 0; i < questions.length; i++) {
    if (matchesFilter(i, filter)) {
      currentIdx = i;
      loadQuestion();
      return;
    }
  }
}

// ============================================================
// Palette
// ============================================================

function renderPalette() {
  paletteContainer.innerHTML = "";

  let correctCnt     = 0;
  let incorrectCnt   = 0;
  let reviewCnt      = 0;
  let unattemptedCnt = 0;

  const indices = activeSectionName && sectionMap[activeSectionName] 
    ? sectionMap[activeSectionName] 
    : questions.map((_, idx) => idx);

  indices.forEach((i, pos) => {
    const q = questions[i];
    const node = document.createElement("div");
    node.className   = "palette-node";
    node.textContent = (activeSectionName && sectionMap[activeSectionName]) ? (pos + 1) : (i + 1);

    if (i === currentIdx) node.classList.add("active");

    const answer = userAnswers[i];

    if (submitted || activeMode === "analysis") {
      if (answer !== null) {
        if (answer === questions[i].correctAnswer) {
          node.classList.add("correct"); correctCnt++;
        } else {
          node.classList.add("incorrect"); incorrectCnt++;
        }
      } else {
        if (visitedStatus[i]) node.classList.add("not-answered");
        unattemptedCnt++;
      }
    } else {
      if (reviewStatus[i]) {
        node.classList.add("reviewed"); reviewCnt++;
      } else if (answer !== null) {
        node.classList.add("attempted");
        if (mode === "quiz") {
          if (answer === questions[i].correctAnswer) {
            node.classList.add("correct"); correctCnt++;
          } else {
            node.classList.add("incorrect"); incorrectCnt++;
          }
        }
      } else {
        if (visitedStatus[i]) node.classList.add("not-answered");
        unattemptedCnt++;
      }
    }

    if (bookmarkStatus[i]) node.classList.add("bookmarked");
    if (isWatchOut[i]) node.classList.add("watched");

    node.addEventListener("click", () => jumpToQuestion(i));
    paletteContainer.appendChild(node);
  });

  const showCounts = mode === "quiz" || submitted || activeMode === "analysis";
  correctCntEl.textContent     = showCounts ? correctCnt : "-";
  incorrectCntEl.textContent   = showCounts ? incorrectCnt : "-";
  reviewCntEl.textContent      = reviewCnt;
  unattemptedCntEl.textContent = unattemptedCnt;
}

// ============================================================
// Submit
// ============================================================

async function confirmSubmit() {
  const total = questions.length;
  let answered = 0;
  let notAnswered = 0;
  let notVisited = 0;
  let markedReview = 0;
  let markedAnswered = 0;

  for (let i = 0; i < total; i++) {
    const ans = userAnswers[i];
    const rev = reviewStatus[i];
    const vis = visitedStatus[i];

    if (ans !== null && rev) {
      markedAnswered++;
    } else if (ans !== null && !rev) {
      answered++;
    } else if (ans === null && rev) {
      markedReview++;
    } else if (ans === null && !rev && vis) {
      notAnswered++;
    } else if (ans === null && !rev && !vis) {
      notVisited++;
    }
  }

  const timeString = formatHMS ? formatHMS(totalTimerSeconds) : "00:00:00";

  const stats = {
    total,
    answered,
    notAnswered,
    notVisited,
    markedReview,
    markedAnswered,
    timeRemaining: timeString
  };

  showSubmitModal(stats, async () => {
    clearInterval(mainTimerInterval);
    clearInterval(qTimerInterval);
    submitted = true;

    submitBtn.disabled    = true;
    submitBtn.textContent = "Submitting…";

    const isPractice = getUrlParam("practice") === "true";
    
    if (isPractice) {
      enterFallbackReview();
      return;
    }

    const savedAttemptId = await submitAttempt();

    if (savedAttemptId) {
      window.location.href = `/analysis/${savedAttemptId}`;
    } else {
      // Persist failed — show inline review as fallback
      enterFallbackReview();
    }
  });
}

function checkCorrectness(q, ans) {
  if (ans === null || ans === undefined) return false;
  if (Array.isArray(ans)) return JSON.stringify(ans) === q.correctAnswer;
  return ans === q.correctAnswer;
}

async function submitAttempt() {
  const answers = questions.map((q, i) => {
    let ans = userAnswers[i];
    if (Array.isArray(ans)) {
      ans = JSON.stringify(ans);
    }
    return {
      questionId:       q.questionId,
      selectedAnswer:   ans,
      isCorrect:        checkCorrectness(q, userAnswers[i]),
      wasMarkedReview:  everMarked[i],
      isWatchOut:       isWatchOut[i],
      timeSpentSeconds: questionTimeSpent[i],
    };
  });

  const currentSec = getUrlParam("section") || (sectionMap && Object.keys(sectionMap).length === 1 ? Object.keys(sectionMap)[0] : null);

  const payload = {
    testId,
    userId:    1,
    startedAt,
    timeTaken: totalTimerSeconds,
    section:   currentSec,
    answers,
  };

  try {
    const res = await fetch("/api/attempts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    attemptId = data.attemptId;
    return data.attemptId;
  } catch (err) {
    console.error("Failed to persist attempt:", err);
    return null;
  }
}

// Fallback: if persist failed, show inline review without analysis page
function enterFallbackReview() {
  document.body.classList.add("analysis-mode");
  document.getElementById("mode-toggle").style.display = "none";
  analysisFilters.style.display = "flex";
  reattemptBox.style.display    = "flex";
  submitBtn.style.display       = "none";
  backHomeBtn.style.display     = "inline-block";
  qModeTag.textContent          = "Analysis Mode (not saved)";

  // Lock controls that only make sense during an active session
  if (pauseBtn) pauseBtn.style.display = "none";       // can't pause a finished test
  if (generateMoreBtn) generateMoreBtn.disabled = true; // can't add more questions post-submit

  reviewFilter  = "all";
  currentIdx    = 0;
  loadQuestion();
}

// ============================================================
// Generate More (Revision Practice Mode)
// ============================================================
async function generateMoreQuestions() {
  const payloadStr = sessionStorage.getItem("revisionPracticePayload");
  if (!payloadStr) {
    alert("Could not find revision filters. Please start a new revision session.");
    return;
  }
  
  const payload = JSON.parse(payloadStr);
  
  // exclude all currently loaded question IDs
  payload.excludeQuestionIds = questions.map(q => q.questionId);
  
  const originalText = generateMoreBtn.textContent;
  generateMoreBtn.textContent = "Generating...";
  generateMoreBtn.disabled = true;
  
  try {
    const res = await fetch("/api/generate-revision-questions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || "Failed to generate more questions");
    }
    
    const data = await res.json();
    if (!data.questions || data.questions.length === 0) {
      alert("No more questions available for this timeframe!");
      return;
    }
    
    const newCount = data.questions.length;
    const oldLength = questions.length;
    
    questions = questions.concat(data.questions);
    appendStateArrays(newCount);
    
    // re-render palette (also updates all stat counts)
    renderPalette();
    
    // Jump to first new question
    currentIdx = oldLength;
    loadQuestion();
    
    // Title is already correctly set, no need to update it here unless testName changes, which it doesn't.
  } catch(err) {
    console.error(err);
    alert(err.message);
  } finally {
    generateMoreBtn.textContent = originalText;
    generateMoreBtn.disabled = false;
  }
}

init();

// Initialize the Hand Pick modal (loads user's custom tests for the "+" button)
if (typeof HandPickModal !== 'undefined') HandPickModal.init();
// --- Theme Toggle Logic ---
document.addEventListener('DOMContentLoaded', () => {
  const themeToggleBtn = document.getElementById('theme-toggle-btn');
  if (!themeToggleBtn) return;

  const currentTheme = localStorage.getItem('theme') || 'light';
  if (currentTheme === 'dark') {
    document.body.classList.add('dark-mode');
    updateThemeIcon(true);
  }

  themeToggleBtn.addEventListener('click', () => {
    document.body.classList.toggle('dark-mode');
    const isDark = document.body.classList.contains('dark-mode');
    localStorage.setItem('theme', isDark ? 'dark' : 'light');
    updateThemeIcon(isDark);
  });

  function updateThemeIcon(isDark) {
    if (isDark) {
      themeToggleBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path></svg>';
    } else {
      themeToggleBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>';
    }
  }
});



// ============================================================
// Section Bar & Language Selector (Image 1 style)
// ============================================================

function setupSections() {
  const bar = document.getElementById("test-section-bar");
  const tabsContainer = document.getElementById("section-tabs");
  const langSelect = document.getElementById("lang-select");

  sectionMap = {};
  questions.forEach((q, idx) => {
    const sec = q.sectionName || "Default Section";
    if (!sectionMap[sec]) sectionMap[sec] = [];
    sectionMap[sec].push(idx);
  });

  const sectionNames = Object.keys(sectionMap);
  if (sectionNames.length > 1) {
    bar.style.display = "flex";
    tabsContainer.innerHTML = "";

    sectionNames.forEach((secName, i) => {
      const btn = document.createElement("button");
      btn.className = "section-tab-btn" + (i === 0 ? " active" : "");
      btn.textContent = secName;
      btn.onclick = () => switchSection(secName);
      tabsContainer.appendChild(btn);
    });

    activeSectionName = sectionNames[0];
  } else {
    bar.style.display = "none";
    activeSectionName = null;
  }

  if (langSelect) {
    langSelect.value = currentLang;
    langSelect.onchange = (e) => {
      currentLang = e.target.value;
      loadQuestion();
    };
  }
}

function switchSection(secName) {
  activeSectionName = secName;
  const buttons = document.querySelectorAll(".section-tab-btn");
  buttons.forEach(btn => {
    btn.classList.toggle("active", btn.textContent === secName);
  });

  // Jump to first question of this section
  if (sectionMap[secName] && sectionMap[secName].length > 0) {
    jumpToQuestion(sectionMap[secName][0]);
  } else {
    renderPalette();
  }
}
