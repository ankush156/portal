// ============================================================
// Analysis page — /analysis/{attempt_id}
//
// Fetches attempt data from GET /api/attempts/{attempt_id}, then
// fetches the attempt history from GET /api/tests/{test_id}/attempts
// to build the history dropdown. Wires up the Solutions and
// Reattempt buttons.
// ============================================================

const MARKS_CORRECT   =  2;
const MARKS_INCORRECT = -0.5;
const CUTOFF_PERCENT  =  0.7;

// ── helpers ──────────────────────────────────────────────────

function getAttemptIdFromUrl() {
  const parts = window.location.pathname.split("/").filter(Boolean);
  // URL is /analysis/{attempt_id}
  return parts.length >= 2 ? parts[1] : null;
}

function fmtHMS(secs) {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString("en-IN", {
    day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

// ── DOM refs ─────────────────────────────────────────────────

const loadingEl    = document.getElementById("loading-state");
const errorEl      = document.getElementById("error-state");
const contentEl    = document.getElementById("content-wrap");
const dropdownWrap = document.getElementById("attempt-dropdown-wrap");
const selectEl     = document.getElementById("attempt-select");

// ── Init ─────────────────────────────────────────────────────

async function init() {
  const attemptId = getAttemptIdFromUrl();

  if (!attemptId) {
    showError();
    return;
  }

  try {
    const res = await fetch(`/api/attempts/${attemptId}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    renderPage(data);
    fetchHistory(data.testId, attemptId);
  } catch (err) {
    console.error("Failed to load attempt:", err);
    showError();
  }
}

// ── Error / loading state ─────────────────────────────────────

function showError() {
  loadingEl.style.display = "none";
  errorEl.style.display   = "flex";
}

// ── Main render ──────────────────────────────────────────────

function renderPage(data) {
  loadingEl.style.display  = "none";
  contentEl.style.display  = "block";

  const {
    attemptId, testId, startedAt, timeTaken,
    score, correctCount, incorrectCount, unansweredCount,
    totalQuestions, accuracy, completionRate, answers,
    sectionName,
  } = data;

  // ── Page subtitle ──
  document.getElementById("page-sub").textContent =
    `Attempt submitted on ${fmtDate(startedAt)}`;

  // ── Metric cards ──
  const maxScore    = totalQuestions * MARKS_CORRECT;
  const avgTimeSecs = totalQuestions > 0 ? Math.round(timeTaken / totalQuestions) : 0;

  document.getElementById("m-score").textContent     = `${score}`;
  document.getElementById("m-score-sub").textContent = `out of ${maxScore} marks`;

  document.getElementById("m-accuracy").textContent     = `${accuracy}%`;
  document.getElementById("m-accuracy-sub").textContent =
    `${correctCount} correct of ${correctCount + incorrectCount} attempted`;

  document.getElementById("m-completion").textContent     = `${completionRate}%`;
  document.getElementById("m-completion-sub").textContent =
    `${correctCount + incorrectCount} of ${totalQuestions} answered`;

  document.getElementById("m-time").textContent     = fmtHMS(avgTimeSecs);
  document.getElementById("m-time-sub").textContent = `total time: ${fmtHMS(timeTaken)}`;

  // ── Insight banner ──
  const cutoffScore  = maxScore * CUTOFF_PERCENT;
  const banner       = document.getElementById("insight-banner");
  const insightIcon  = document.getElementById("insight-icon");
  const insightTag   = banner.querySelector(".insight-tag");
  const insightHead  = document.getElementById("insight-heading");
  const insightText  = document.getElementById("insight-text");

  if (score >= cutoffScore) {
    banner.classList.add("passed");
    insightIcon.textContent = "🎉";
    insightTag.textContent  = "RESULT";
    insightHead.textContent = `You cleared the cutoff by ${(score - cutoffScore).toFixed(1)} marks!`;
    insightText.textContent = "Great performance. Review the solutions to solidify your understanding.";
  } else {
    banner.classList.remove("passed");
    insightIcon.textContent = "⚠️";
    insightTag.textContent  = "RESULT";
    insightHead.textContent = `You missed the cutoff by ${(cutoffScore - score).toFixed(1)} marks.`;
    insightText.textContent =
      `Target cutoff: ${cutoffScore.toFixed(1)} / ${maxScore} (${Math.round(CUTOFF_PERCENT * 100)}%). ` +
      `Use the Solutions view to go through incorrect and skipped questions.`;
  }

  // ── Donut chart ──
  renderDonut(correctCount, incorrectCount, unansweredCount, totalQuestions);

  document.getElementById("legend-correct").textContent   = `${correctCount} Correct`;
  document.getElementById("legend-incorrect").textContent = `${incorrectCount} Incorrect`;
  document.getElementById("legend-skipped").textContent   = `${unansweredCount} Skipped`;
  document.getElementById("donut-total").textContent      = totalQuestions;

  // ── Score details ──
  const correctPts   =  correctCount * MARKS_CORRECT;
  const incorrectPts =  incorrectCount * MARKS_INCORRECT;

  document.getElementById("sd-correct").textContent      = `${correctCount} × +${MARKS_CORRECT}`;
  document.getElementById("sd-correct-pts").textContent  = `+${correctPts.toFixed(1)}`;
  document.getElementById("sd-incorrect").textContent    = `${incorrectCount} × −${Math.abs(MARKS_INCORRECT)}`;
  document.getElementById("sd-incorrect-pts").textContent = `−${Math.abs(incorrectPts).toFixed(1)}`;
  document.getElementById("sd-skipped").textContent      = `${unansweredCount} × 0`;
  document.getElementById("sd-total").textContent        = `${score}`;
  document.querySelector(".total-row .score-row-points").classList.add(
    score >= 0 ? "positive" : "negative"
  );

  // ── Cutoff bar ──
  const fillPct   = Math.min(100, Math.max(0, (score / maxScore) * 100));
  const markerPct = Math.min(100, (CUTOFF_PERCENT * 100));

  document.getElementById("cutoff-bar-fill").style.width   = `${fillPct}%`;
  document.getElementById("cutoff-bar-marker").style.left  = `${markerPct}%`;
  document.getElementById("cutoff-bar-target").textContent = `Cutoff (${Math.round(CUTOFF_PERCENT * 100)}%)`;
  document.getElementById("cutoff-bar-max").textContent    = `Max (${maxScore})`;

  // ── Action buttons ──
  document.getElementById("btn-solutions").addEventListener("click", () => {
    let url = `/tests/${testId}?attemptId=${attemptId}&mode=analysis`;
    if (sectionName) {
      url += `&section=${encodeURIComponent(sectionName)}`;
    }
    window.location.href = url;
  });

  document.getElementById("btn-reattempt").addEventListener("click", () => {
    if (!confirm("Are you sure you want to start a new reattempt for this test?")) return;
    let url = `/tests/${testId}`;
    if (sectionName) {
      url += `?section=${encodeURIComponent(sectionName)}`;
    }
    window.location.href = url;
  });

  document.getElementById("btn-home").addEventListener("click", () => {
    window.location.href = "/";
  });
}

// ── Donut SVG ────────────────────────────────────────────────

function renderDonut(correct, incorrect, skipped, total) {
  const svg = document.getElementById("donut-svg");
  svg.innerHTML = "";

  const cx = 60, cy = 60, r = 44;
  const circum = 2 * Math.PI * r;

  const segments = [
    { count: correct,   color: "#16a34a" },
    { count: incorrect, color: "#dc2626" },
    { count: skipped,   color: "#cbd5e1" },
  ];

  // If everything is zero, draw a grey ring
  if (total === 0) {
    const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    Object.assign(circle, {});
    circle.setAttribute("cx", cx);
    circle.setAttribute("cy", cy);
    circle.setAttribute("r", r);
    circle.setAttribute("fill", "none");
    circle.setAttribute("stroke", "#e4e9f2");
    circle.setAttribute("stroke-width", "12");
    svg.appendChild(circle);
    return;
  }

  let offset = 0;

  segments.forEach(({ count, color }) => {
    if (count <= 0) return;
    const pct    = count / total;
    const dash   = pct * circum;
    const gap    = circum - dash;

    const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    circle.setAttribute("cx", cx);
    circle.setAttribute("cy", cy);
    circle.setAttribute("r", r);
    circle.setAttribute("fill", "none");
    circle.setAttribute("stroke", color);
    circle.setAttribute("stroke-width", "12");
    circle.setAttribute("stroke-dasharray", `${dash} ${gap}`);
    circle.setAttribute("stroke-dashoffset", offset);
    circle.setAttribute("stroke-linecap", "butt");

    svg.appendChild(circle);
    offset += dash;
  });
}

// ── History dropdown ──────────────────────────────────────────

async function fetchHistory(testId, currentAttemptId) {
  try {
    const res = await fetch(`/api/tests/${testId}/attempts`);
    if (!res.ok) return;

    const data = await res.json();
    if (!data.attempts || data.attempts.length <= 1) return;

    buildDropdown(data.attempts, currentAttemptId);
  } catch (err) {
    console.warn("Could not fetch attempt history:", err);
  }
}

function buildDropdown(attempts, currentAttemptId) {
  // attempts are newest-first from the API
  selectEl.innerHTML = "";

  attempts.forEach((a) => {
    const opt   = document.createElement("option");
    opt.value   = a.attemptId;
    const isLatest = attempts[0].attemptId === a.attemptId;
    opt.textContent = `Attempt ${a.attemptNo} — Score: ${a.score}${isLatest ? " (Latest)" : ""}`;

    if (a.attemptId === currentAttemptId) opt.selected = true;
    selectEl.appendChild(opt);
  });

  selectEl.addEventListener("change", () => {
    window.location.href = `/analysis/${selectEl.value}`;
  });

  dropdownWrap.style.display = "flex";
}

// ── Run ──────────────────────────────────────────────────────

init();
