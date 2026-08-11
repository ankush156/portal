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

  try {
    const res = await fetch(`/api/tests/${testId}`);
    if (!res.ok) throw new Error("Failed to fetch test data");
    const data = await res.json();
    
    if (!data.isMockTest) {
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
    await initAnalysisMode(attemptParam);
  } else {
    // NORMAL MODE — fresh or retake
    await initNormalMode();
  }
}

// ── Normal mode ───────────────────────────────────────────────

async function initNormalMode() {
  activeMode = "normal";

  // Fetch questions
  let fetchedData;
  try {
    const res = await fetch(`/api/tests/${testId}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    fetchedData = await res.json();
  } catch (err) {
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

async function initAnalysisMode(attemptParamId) {
  activeMode = "analysis";
  attemptId  = attemptParamId;

  // Fetch questions and saved attempt in parallel
  let questionsData, attemptData;
  try {
    const [qRes, aRes] = await Promise.all([
      fetch(`/api/tests/${testId}`),
      fetch(`/api/attempts/${attemptId}`),
    ]);
    if (!qRes.ok || !aRes.ok) throw new Error("Load failed");
    questionsData = await qRes.json();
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

  // Build question_id → index map for fast lookup
  const qIdxMap = {};
  questions.forEach((q, i) => { qIdxMap[q.questionId] = i; });

  initStateArrays();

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

  const testTitle = questionsData.testName ? questionsData.testName : "Practice Test";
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
    questions.forEach((q, i) => { bookmarkStatus[i] = ids.has(q.questionId); });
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
      saveRatingBtn.textContent = "Save Rating";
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
// Rendering
// ============================================================

function loadQuestion() {
  const q = questions[currentIdx];

  qNumDisplay.textContent  = `Question ${currentIdx + 1} of ${questions.length}`;
  questionText.textContent = q.question;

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

  OPTION_KEYS.forEach((key) => {
    const optionText = q[`option${key.toUpperCase()}`];
    if (!optionText) return;

    const btn = document.createElement("button");
    btn.className   = "option-btn";
    btn.textContent = `${key}) ${optionText}`;

    if (effectiveAnswer === key) btn.classList.add("selected");

    if (showFeedback) {
      btn.disabled = true;
      if (key === q.correctAnswer)                             btn.classList.add("correct-show");
      if (effectiveAnswer === key && key !== q.correctAnswer)  btn.classList.add("incorrect-show");
    }

    // In analysis mode with reattempt ON and no answer yet → keep clickable
    if (activeMode === "analysis" && isReattemptActive && reattemptAnswers[currentIdx] === null) {
      btn.disabled = false;
    }

    if (q.isActive === false) {
      btn.disabled = true;
    }

    btn.addEventListener("click", () => selectAnswer(key));
    optionsContainer.appendChild(btn);
  });

  // Explanation card
  if (showFeedback && q.explanation) {
    meaningCard.style.display = "block";
    expContent.textContent    = q.explanation;
    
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

  renderPalette();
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

  questions.forEach((q, i) => {
    const node = document.createElement("div");
    node.className   = "palette-node";
    node.textContent = i + 1;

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

async function submitAttempt() {
  const answers = questions.map((q, i) => ({
    questionId:       q.questionId,
    selectedAnswer:   userAnswers[i],
    isCorrect:        userAnswers[i] !== null && userAnswers[i] === q.correctAnswer,
    wasMarkedReview:  everMarked[i],
    isWatchOut:       isWatchOut[i],
    timeSpentSeconds: questionTimeSpent[i],
  }));

  const payload = {
    testId,
    userId:    1,
    startedAt,
    timeTaken: totalTimerSeconds,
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