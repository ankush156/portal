const OPTION_KEYS = ["a", "b", "c", "d"];

let questions = [];
let userAnswers = [];
let reviewStatus = [];
let everMarked = [];
let isWatchOut = [];
let bookmarkStatus = [];
let questionTimeSpent = [];
let visitedStatus = [];

let currentIdx = 0;
let submitted = false;
let reviewFilter = "all";
let mode = "quiz"; // "quiz" or "test"

let totalTimerSeconds = 0;
let mainTimerInterval = null;
let qTimerInterval = null;

let sessionId = null;

const timerDisplay = document.getElementById("timer-display");
const qNumDisplay = document.getElementById("q-num-display");
const questionText = document.getElementById("question-text");
const optionsContainer = document.getElementById("options-container");
const timeSpentTag = document.getElementById("time-spent-tag");
const meaningCard = document.getElementById("meaning-card");
const expContent = document.getElementById("exp-content");

const prevBtn = document.getElementById("prev-btn");
const nextBtn = document.getElementById("next-btn");
const reviewBtn = document.getElementById("review-btn");
const bookmarkBtn = document.getElementById("bookmark-btn");
const watchOutBtn = document.getElementById("watch-out-btn");
const reportBtn = document.getElementById("report-btn");
const submitBtn = document.getElementById("submit-paper-btn");
const generateMoreBtn = document.getElementById("generate-more-btn");
const backHomeBtn = document.getElementById("back-home-btn");
const pauseBtn = document.getElementById("pause-btn");
const pauseOverlay = document.getElementById("pause-overlay");
const resumeBtn = document.getElementById("resume-btn");

const correctCntEl = document.getElementById("correct-cnt");
const incorrectCntEl = document.getElementById("incorrect-cnt");
const reviewCntEl = document.getElementById("review-cnt");
const unattemptedCntEl = document.getElementById("unattempted-cnt");
const paletteContainer = document.getElementById("palette-container");
const analysisFilters = document.getElementById("analysis-filters");

function getSessionIdFromUrl() {
  const parts = window.location.pathname.split("/").filter(Boolean);
  return parts.length >= 3 ? parts[2] : null;
}

async function init() {
  sessionId = getSessionIdFromUrl();
  if (!sessionId) {
    alert("Invalid session URL.");
    window.location.href = "/practice";
    return;
  }

  const urlParams = new URLSearchParams(window.location.search);
  const isAnalysis = urlParams.get("mode") === "analysis";

  if (isAnalysis) {
    try {
      const res = await fetch(`/api/practice/session/${sessionId}`);
      if (!res.ok) throw new Error("Failed to load past session");
      const data = await res.json();
      questions = data.questions;
      
      initStateArrays(0);
      questions.forEach((q, i) => {
        userAnswers[i] = q.selectedAnswer;
        questionTimeSpent[i] = q.timeSpentSeconds || 0;
      });
      
      submitted = true;
      document.getElementById("mode-toggle").style.display = "none";
      analysisFilters.style.display = "flex";
      submitBtn.style.display = "none";
      backHomeBtn.style.display = "inline-block";
      document.getElementById("q-mode-tag").textContent = "Review Mode";
    } catch (err) {
      alert("Error loading past session.");
      console.error(err);
      return;
    }
  } else {
    const storedQuestions = sessionStorage.getItem("practiceQuestions");
    if (storedQuestions) {
      questions = JSON.parse(storedQuestions);
    }

    if (!questions || questions.length === 0) {
      alert("No active practice session found in storage. Please start a new one.");
      window.location.href = "/practice";
      return;
    }
    
    initStateArrays(0);
  }

  await fetchExistingBookmarks();
  wireEvents();
  if (!submitted) startTimers();
  loadQuestion();
}

function initStateArrays(startIndex) {
  for (let i = startIndex; i < questions.length; i++) {
    userAnswers.push(null);
    reviewStatus.push(false);
    everMarked.push(false);
    isWatchOut.push(false);
    bookmarkStatus.push(false);
    questionTimeSpent.push(0);
    visitedStatus.push(false);
  }
}

async function fetchExistingBookmarks() {
  try {
    const res = await fetch("/api/bookmarks?user_id=1");
    if (!res.ok) return;
    const data = await res.json();
    const ids = new Set(data.bookmarks.map((b) => b.questionId));
    questions.forEach((q, i) => { bookmarkStatus[i] = ids.has(q.questionId); });
  } catch (err) {
    console.warn(err);
  }
}

function wireEvents() {
  prevBtn.addEventListener("click", () => navigateQuestion(-1));
  nextBtn.addEventListener("click", () => navigateQuestion(1));
  reviewBtn.addEventListener("click", toggleReview);
  bookmarkBtn.addEventListener("click", toggleBookmark);
  watchOutBtn.addEventListener("click", toggleWatchOut);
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
  submitBtn.addEventListener("click", confirmSubmit);
  generateMoreBtn.addEventListener("click", fetchMoreQuestions);
  backHomeBtn.addEventListener("click", () => (window.location.href = "/practice"));

  // Hand-pick sessions: hide Generate More (questions are fixed)
  if (sessionId === "handpick") {
    generateMoreBtn.style.display = "none";
  }

  document.querySelectorAll(".filter-chip").forEach((chip) => {
    chip.addEventListener("click", () => setReviewFilter(chip.dataset.filter, chip));
  });

  const quizModeBtn = document.getElementById("quiz-mode-btn");
  const testModeBtn = document.getElementById("test-mode-btn");
  if (quizModeBtn && testModeBtn) {
    quizModeBtn.addEventListener("click", () => setMode("quiz", quizModeBtn, testModeBtn));
    testModeBtn.addEventListener("click", () => setMode("test", testModeBtn, quizModeBtn));
  }
}

function setMode(newMode, activeBtn, inactiveBtn) {
  if (submitted) return;
  mode = newMode;
  activeBtn.classList.add("active");
  inactiveBtn.classList.remove("active");
  document.getElementById("q-mode-tag").textContent = mode === "quiz" ? "Practice Mode" : "Test Mode";
  loadQuestion();
}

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
      timeSpentTag.textContent = `Time spent on this question: ${questionTimeSpent[currentIdx]}s`;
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
    startTimers();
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
// Rendering helpers — polymorphic JSON question support
// ============================================================

function renderQuestionContent(el, q) {
  el.innerHTML = "";
  const c = q.contentJson;

  if (!c) {
    el.textContent = q.question || "";
    return;
  }

  const type = q.questionType || "standard";

  if (type === "standard") {
    const raw = c.text || q.question || "";
    raw.split("\n\n").forEach(para => {
      const p = document.createElement("p");
      para.split("\n").forEach((line, i) => {
        if (i > 0) p.appendChild(document.createElement("br"));
        p.appendChild(document.createTextNode(line));
      });
      el.appendChild(p);
    });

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
    el.textContent = c.text || q.question || JSON.stringify(c);
  }
}

function renderOptions(q, effectiveAnswer, showFeedback) {
  optionsContainer.innerHTML = "";

  let opts = [];
  if (Array.isArray(q.optionsJson) && q.optionsJson.length) {
    opts = q.optionsJson.map(o => ({ id: o.id, text: o.text }));
  } else {
    OPTION_KEYS.forEach(key => {
      const t = q[`option${key.toUpperCase()}`];
      if (t) opts.push({ id: key, text: t });
    });
  }

  opts.forEach(({ id, text }) => {
    const btn = document.createElement("button");
    btn.className   = "option-btn";
    btn.textContent = `${id}) ${text}`;

    if (effectiveAnswer === id) btn.classList.add("selected");

    if (showFeedback) {
      if (mode === "quiz") btn.disabled = true;
      if (submitted) btn.disabled = true;
      
      if (id === q.correctAnswer) btn.classList.add("correct-show");
      if (effectiveAnswer === id && id !== q.correctAnswer) btn.classList.add("incorrect-show");
    }

    if (q.isActive === false) btn.disabled = true;

    btn.addEventListener("click", () => selectAnswer(id));
    optionsContainer.appendChild(btn);
  });
}

function renderExplanation(q) {
  expContent.innerHTML = "";

  const blocks = q.explanationJson;
  if (Array.isArray(blocks) && blocks.length) {
    blocks.forEach(block => {
      if (block.type === "text") {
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

function loadQuestion() {
  const q = questions[currentIdx];
  qNumDisplay.textContent = `Question ${currentIdx + 1} of ${questions.length}`;
  renderQuestionContent(questionText, q);

  const askedInTag = document.getElementById("q-asked-in-tag");
  if (askedInTag) {
    if (q.askedIn) {
      askedInTag.textContent = `Asked In: ${q.askedIn}`;
      askedInTag.style.display = "inline-block";
    } else {
      askedInTag.style.display = "none";
    }
  }

  timeSpentTag.textContent = `Time spent on this question: ${questionTimeSpent[currentIdx]}s`;
  
  if (!submitted) {
    visitedStatus[currentIdx] = true;
  }

  const effectiveAnswer = userAnswers[currentIdx];
  const showFeedback = (submitted || (mode === "quiz" && effectiveAnswer !== null));

  renderOptions(q, effectiveAnswer, showFeedback);

  // Render math in question text and options (explanation has its own renderMath call)
  if (window.renderMath) {
    window.renderMath(questionText);
    window.renderMath(optionsContainer);
  }

  if (showFeedback && (q.explanation || (q.explanationJson && q.explanationJson.length))) {
    meaningCard.style.display = "block";
    renderExplanation(q);
  } else {
    meaningCard.style.display = "none";
  }

  reviewBtn.textContent = reviewStatus[currentIdx] ? "Unmark Review" : "Mark for Review";
  reviewBtn.classList.toggle("marked", reviewStatus[currentIdx]);
  bookmarkBtn.textContent = bookmarkStatus[currentIdx] ? "★ Bookmarked" : "★ Bookmark";
  bookmarkBtn.classList.toggle("active", bookmarkStatus[currentIdx]);
  watchOutBtn.textContent = isWatchOut[currentIdx] ? "⚠ Watching" : "⚠ Watch Out";
  watchOutBtn.classList.toggle("active", isWatchOut[currentIdx]);

  if (q.isActive === false) {
    if (reportBtn) reportBtn.style.display = "none";
  } else if (reportBtn) {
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

  prevBtn.disabled = currentIdx === 0;
  
  if (currentIdx === questions.length - 1 && !submitted) {
    nextBtn.style.display = "none";
    generateMoreBtn.style.display = "inline-block";
  } else {
    nextBtn.style.display = "inline-block";
    generateMoreBtn.style.display = "none";
    nextBtn.disabled = currentIdx === questions.length - 1;
  }

  // Wire the Hand Pick "+" button to open the modal for this question
  const hpAddBtn = document.getElementById("hp-add-btn");
  if (hpAddBtn && q && q.questionId) {
    hpAddBtn.onclick = () => {
      if (typeof HandPickModal !== 'undefined') HandPickModal.open(q.questionId);
    };
  }

  renderPalette();
}

function selectAnswer(key) {
  if (submitted) return;
  userAnswers[currentIdx] = key;
  loadQuestion();
}

function toggleReview() {
  if (submitted) return;
  reviewStatus[currentIdx] = !reviewStatus[currentIdx];
  if (reviewStatus[currentIdx]) everMarked[currentIdx] = true;
  loadQuestion();
}

function toggleWatchOut() {
  isWatchOut[currentIdx] = !isWatchOut[currentIdx];
  loadQuestion();
}

async function toggleBookmark() {
  const questionId = questions[currentIdx].questionId;
  try {
    const res = await fetch("/api/bookmarks/toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questionId, userId: 1 })
    });
    if (!res.ok) throw new Error("Bookmark failed");
    const data = await res.json();
    bookmarkStatus[currentIdx] = data.bookmarked;
  } catch (err) {
    console.error(err);
  }
  loadQuestion();
}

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
  const answer = userAnswers[idx];
  const isAttempted = answer !== null;
  const isCorrect = isAttempted && answer === questions[idx].correctAnswer;

  if (filter === "correct") return isCorrect;
  if (filter === "incorrect") return isAttempted && !isCorrect;
  if (filter === "unattempted") return !isAttempted;
  if (filter === "watchout") return isWatchOut[idx];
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

function renderPalette() {
  paletteContainer.innerHTML = "";
  let correctCnt = 0;
  let incorrectCnt = 0;
  let reviewCnt = 0;
  let unattemptedCnt = 0;

  questions.forEach((q, i) => {
    const node = document.createElement("div");
    node.className = "palette-node";
    node.textContent = i + 1;
    if (i === currentIdx) node.classList.add("active");

    const answer = userAnswers[i];

    if (submitted) {
      if (answer !== null) {
        if (answer === q.correctAnswer) { node.classList.add("correct"); correctCnt++; }
        else { node.classList.add("incorrect"); incorrectCnt++; }
      } else { unattemptedCnt++; }
    } else {
      if (reviewStatus[i]) { node.classList.add("reviewed"); reviewCnt++; }
      else if (answer !== null) {
        node.classList.add("attempted");
        if (mode === "quiz") {
          if (answer === q.correctAnswer) { node.classList.add("correct"); correctCnt++; }
          else { node.classList.add("incorrect"); incorrectCnt++; }
        } else {
          // In test mode, we just show attempted style (no correct/incorrect colors yet)
          // node.classList.add("attempted"); is already applied. We'll just count as attempted.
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

  correctCntEl.textContent = correctCnt;
  incorrectCntEl.textContent = incorrectCnt;
  reviewCntEl.textContent = reviewCnt;
  unattemptedCntEl.textContent = unattemptedCnt;
}

async function fetchMoreQuestions() {
  generateMoreBtn.disabled = true;
  generateMoreBtn.textContent = "Loading...";

  try {
    const res = await fetch("/api/practice/generate-more", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId })
    });

    if (!res.ok) throw new Error("Failed to generate more questions");
    const data = await res.json();
    
    if (!data.questions || data.questions.length === 0) {
      alert("No more unique questions available in the question bank for these filters!");
      return;
    }

    const oldLen = questions.length;
    questions.push(...data.questions);
    initStateArrays(oldLen);

    sessionStorage.setItem("practiceQuestions", JSON.stringify(questions));

    // Move to the first new question
    currentIdx = oldLen;
    loadQuestion();
  } catch (err) {
    console.error(err);
    alert("Could not load more questions.");
  } finally {
    generateMoreBtn.disabled = false;
    generateMoreBtn.textContent = "Generate More";
  }
}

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

    submitBtn.disabled = true;
    submitBtn.textContent = "Submitting…";
    generateMoreBtn.style.display = "none";
    nextBtn.style.display = "inline-block";

    const answersPayload = questions.map((q, i) => ({
      questionId: q.questionId,
      selectedAnswer: userAnswers[i],
      isCorrect: userAnswers[i] !== null && userAnswers[i] === q.correctAnswer,
      timeSpentSeconds: questionTimeSpent[i],
    }));

    try {
      // Hand-pick sessions have no DB session — skip saving answers
      if (sessionId !== "handpick") {
        const res = await fetch("/api/practice/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, answers: answersPayload })
        });
        if (!res.ok) console.error("Failed to save practice answers");
      }
    } catch (err) {
      console.error("Submit error:", err);
    }

    // Switch to review mode inline
    document.getElementById("mode-toggle").style.display = "none";
    analysisFilters.style.display = "flex";
    submitBtn.style.display = "none";
    backHomeBtn.style.display = "inline-block";
    document.getElementById("q-mode-tag").textContent = "Review Mode";
    document.body.classList.add("analysis-mode");
    
    reviewFilter = "all";
    currentIdx = 0;
    loadQuestion();
  });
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

