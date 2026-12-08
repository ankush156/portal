/**
 * Previous Year Papers Frontend Logic
 * Implements multi-step flow: Org/Exam -> Mode -> Subject (if sectional) -> Tests List + Live Filters
 */

let state = {
  meta: {},
  currentOrg: "SSC",
  currentExam: "CGL",
  currentMode: "full", // "full" | "sectional"
  currentSection: null, // e.g. "English Language & Comprehension"
  selectedTiers: [],
  selectedYears: [],
  sectionsList: [],
  tests: []
};

document.addEventListener("DOMContentLoaded", async () => {
  await loadMetadata();
  renderExamSelection();
});

// ── Step 1: Load Meta & Render Exams ──────────────────────────────────
async function loadMetadata() {
  try {
    const res = await fetch("/api/pyq/meta");
    const data = await res.json();
    state.meta = data.metadata || {};
  } catch (err) {
    console.error("Failed to load PYQ metadata", err);
  }
}

function renderExamSelection() {
  const container = document.getElementById("exam-grid");
  container.innerHTML = "";

  const orgData = state.meta[state.currentOrg] || {};
  Object.keys(orgData).forEach(exam => {
    const info = orgData[exam];
    const card = document.createElement("div");
    card.className = "exam-card";
    card.onclick = () => selectExam(exam);
    card.innerHTML = `
      <div class="exam-card-title">${state.currentOrg} ${exam}</div>
      <div class="exam-card-meta">
        <div>📊 Total Papers: <strong>${info.total_tests}</strong></div>
        <div>📅 Available Years: ${info.years.join(", ")}</div>
      </div>
    `;
    container.appendChild(card);
  });

  updateBreadcrumb();
}

function selectExam(exam) {
  state.currentExam = exam;
  showStep("step-mode-select");
  updateBreadcrumb();
}

// ── Step 2: Mode Selection (Full vs Sectional) ────────────────────────
async function selectTestMode(mode) {
  state.currentMode = mode;
  if (mode === "full") {
    state.currentSection = null;
    await setupTestsListing();
    showStep("step-tests-view");
  } else {
    await loadSections();
    showStep("step-subject-select");
  }
  updateBreadcrumb();
}

// ── Step 2B: Sectional Subject Selection (Image 2) ───────────────────
async function loadSections() {
  try {
    const res = await fetch(`/api/pyq/sections?exam_name=${state.currentExam}`);
    const data = await res.json();
    state.sectionsList = data.sections || [];

    const container = document.getElementById("subject-cards-container");
    container.innerHTML = "";

    state.sectionsList.forEach(sec => {
      const card = document.createElement("div");
      card.className = "subject-card";
      card.onclick = () => selectSection(sec.section_name);
      card.innerHTML = `
        <div class="subject-icon">${sec.icon}</div>
        <div class="subject-title">${sec.display_title}</div>
        <div class="subject-count">${sec.test_count} tests</div>
      `;
      container.appendChild(card);
    });
  } catch (err) {
    console.error("Failed to load sections", err);
  }
}

async function selectSection(sectionName) {
  state.currentSection = sectionName;
  await setupTestsListing();
  showStep("step-tests-view");
  updateBreadcrumb();
}

// ── Step 3: Tests Listing & Live Filters (Image 1) ────────────────────
async function setupTestsListing() {
  // Populate Year Filter checkboxes based on exam metadata
  const yearContainer = document.getElementById("year-filters");
  yearContainer.innerHTML = "";

  const orgData = state.meta[state.currentOrg] || {};
  const examInfo = orgData[state.currentExam] || { years: [], tiers: [] };

  // Set default selected year to latest available year
  if (examInfo.years.length > 0 && state.selectedYears.length === 0) {
    state.selectedYears = [examInfo.years[0]];
  }

  examInfo.years.forEach(yr => {
    const isChecked = state.selectedYears.includes(yr) ? "checked" : "";
    const label = document.createElement("label");
    label.className = "filter-label";
    label.innerHTML = `
      <input type="checkbox" name="year" value="${yr}" ${isChecked} onchange="applyFilters()">
      <span>${yr}</span>
    `;
    yearContainer.appendChild(label);
  });

  // Populate Tier filters
  const tierInputs = document.querySelectorAll('#tier-filters input[name="tier"]');
  tierInputs.forEach(input => {
    input.checked = state.selectedTiers.includes(parseInt(input.value));
  });

  await fetchAndRenderTests();
}

async function fetchAndRenderTests() {
  const params = new URLSearchParams({
    org: state.currentOrg,
    exam: state.currentExam
  });

  if (state.selectedTiers.length === 1) {
    params.append("tier", state.selectedTiers[0]);
  }
  if (state.selectedYears.length === 1) {
    params.append("year", state.selectedYears[0]);
  }
  if (state.currentSection) {
    params.append("section", state.currentSection);
  }

  const listContainer = document.getElementById("tests-list");
  listContainer.innerHTML = "<div style='color:#94a3b8; padding:20px 0;'>Loading papers...</div>";

  try {
    const res = await fetch(`/api/pyq/tests?${params.toString()}`);
    const data = await res.json();
    state.tests = data.tests || [];

    // Header Title
    const yearText = state.selectedYears.length === 1 ? ` ${state.selectedYears[0]}` : "";
    const sectionText = state.currentSection ? ` [${state.currentSection}]` : "";
    document.getElementById("tests-title").textContent = 
      `${state.currentOrg} ${state.currentExam}${yearText}${sectionText} Question Paper (Total Tests: ${data.total})`;

    renderTestCards();
  } catch (err) {
    console.error("Failed to fetch tests", err);
    listContainer.innerHTML = "<div style='color:#ef4444;'>Failed to load tests.</div>";
  }
}

function renderTestCards() {
  const container = document.getElementById("tests-list");
  container.innerHTML = "";

  if (state.tests.length === 0) {
    container.innerHTML = "<div style='color:#94a3b8; padding:20px 0;'>No test papers found for the selected criteria.</div>";
    return;
  }

  state.tests.forEach(test => {
    const card = document.createElement("div");
    card.className = "test-card";

    let actionBtnHTML = "";
    let bottomStatusHTML = "";

    const testUrl = state.currentSection
      ? `/tests/${test.test_id}?type=pyq&section=${encodeURIComponent(state.currentSection)}`
      : `/tests/${test.test_id}?type=pyq`;

    if (test.status === "completed") {
      actionBtnHTML = `
        <a href="/analysis/${test.attempt_id}" class="btn-analysis">Analysis</a>
        <a href="${testUrl}" class="btn-start" style="background:#0284c7;">Reattempt</a>
      `;
      bottomStatusHTML = `
        <span class="status-badge status-completed">
          Score: ${test.user_score !== null ? test.user_score : "-"} / ${test.total_marks} Marks
        </span>
      `;
    } else if (test.status === "in_progress") {
      actionBtnHTML = `
        <a href="${testUrl}" class="btn-resume">Resume Now</a>
      `;
      bottomStatusHTML = `
        <span class="status-badge" style="color:var(--amber);">In Progress</span>
      `;
    } else {
      actionBtnHTML = `
        <a href="${testUrl}" class="btn-start">Start Now</a>
      `;
      bottomStatusHTML = `
        <span class="lang-tag">🌐 English, Hindi</span>
      `;
    }

    card.innerHTML = `
      <div class="test-card-top">
        <div class="test-card-title-group">
          <div class="test-card-title">${test.name}</div>
          <div class="test-card-meta">
            <span class="test-card-meta-item">⏱️ ${test.duration_minutes} Mins</span>
            <span class="test-card-meta-item">📝 ${test.total_questions} Questions</span>
            <span class="test-card-meta-item">🎯 ${test.total_marks} Marks</span>
            ${test.shift ? `<span class="test-card-meta-item" style="color:#0284c7; font-weight:600;">Shift ${test.shift}</span>` : ""}
          </div>
        </div>
        <div class="test-card-actions">
          ${actionBtnHTML}
        </div>
      </div>
      <div class="test-card-bottom">
        ${bottomStatusHTML}
      </div>
    `;

    container.appendChild(card);
  });
}

function applyFilters() {
  const tierCheckboxes = document.querySelectorAll('#tier-filters input[name="tier"]:checked');
  state.selectedTiers = Array.from(tierCheckboxes).map(cb => parseInt(cb.value));

  const yearCheckboxes = document.querySelectorAll('#year-filters input[name="year"]:checked');
  state.selectedYears = Array.from(yearCheckboxes).map(cb => parseInt(cb.value));

  fetchAndRenderTests();
}

// ── Navigation & Stepper Helpers ─────────────────────────────────────
function showStep(stepId) {
  document.querySelectorAll(".step-view").forEach(el => el.style.display = "none");
  const target = document.getElementById(stepId);
  if (target) target.style.display = "block";
}

function updateBreadcrumb() {
  const bc = document.getElementById("breadcrumb");
  let html = `<span class="bc-item bc-link" onclick="resetToHome()">Previous Year</span>`;

  if (document.getElementById("step-exam-select").style.display !== "block") {
    html += ` <span class="bc-sep">›</span> <span class="bc-item bc-link" onclick="selectExam('${state.currentExam}')">${state.currentOrg} ${state.currentExam}</span>`;
  }

  if (document.getElementById("step-tests-view").style.display === "block") {
    const modeLabel = state.currentMode === "full" ? "Full Tests" : `Sectional: ${state.currentSection || ""}`;
    html += ` <span class="bc-sep">›</span> <span class="bc-active">${modeLabel}</span>`;
  } else if (document.getElementById("step-subject-select").style.display === "block") {
    html += ` <span class="bc-sep">›</span> <span class="bc-active">Select Subject</span>`;
  }

  bc.innerHTML = html;
}

function resetToHome() {
  state.currentExam = "CGL";
  state.currentMode = "full";
  state.currentSection = null;
  state.selectedTiers = [];
  state.selectedYears = [];
  showStep("step-exam-select");
  updateBreadcrumb();
}
