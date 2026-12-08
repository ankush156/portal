/**
 * Redesigned Previous Year Papers Frontend Logic
 * Single-screen explorer with Exam tabs, Full/Sectional mode, Year/Tier/Status/Search filters,
 * Light/Dark mode sync, and real user summary stats.
 */

const pyqState = {
  meta: {},
  currentOrg: "SSC",
  currentExam: "CGL",
  currentMode: "full", // "full" | "sectional"
  currentSection: null,
  selectedYear: "All",
  selectedTier: "All",
  selectedStatus: "All",
  searchQuery: "",
  sectionsList: [],
  tests: [],
};

// Theme sync
const pyqThemeToggle = document.getElementById("pyq-theme-toggle");
const pyqThemeIcon = document.getElementById("pyq-theme-icon");
const pyqThemeLabel = document.getElementById("pyq-theme-label");

function syncThemeUI() {
  const isDark = document.body.classList.contains("dark");
  if (pyqThemeIcon) pyqThemeIcon.innerHTML = isDark ? "&#9728;&#65039;" : "&#127769;";
  if (pyqThemeLabel) pyqThemeLabel.textContent = isDark ? "Light Mode" : "Dark Mode";
}

if (localStorage.getItem("portal_theme") === "dark") {
  document.body.classList.add("dark");
}
syncThemeUI();

if (pyqThemeToggle) {
  pyqThemeToggle.addEventListener("click", () => {
    document.body.classList.toggle("dark");
    localStorage.setItem("portal_theme", document.body.classList.contains("dark") ? "dark" : "light");
    syncThemeUI();
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  await Promise.all([loadSummary(), loadMetadata()]);
  renderExamTabs();
  populateYearSelect();
  await fetchTests();
});

async function loadSummary() {
  try {
    const res = await fetch("/api/pyq/summary");
    if (!res.ok) return;
    const data = await res.json();
    document.getElementById("pyq-stat-total").textContent = data.total_papers ?? 0;
    document.getElementById("pyq-stat-attempted").textContent = data.papers_attempted ?? 0;
    document.getElementById("pyq-stat-avg").textContent =
      data.papers_attempted > 0 ? data.avg_score : "-";
  } catch (err) {
    console.error("Failed to load PYQ summary", err);
  }
}

async function loadMetadata() {
  try {
    const res = await fetch("/api/pyq/meta");
    if (!res.ok) return;
    const data = await res.json();
    pyqState.meta = data.metadata || {};
    const orgData = pyqState.meta[pyqState.currentOrg] || {};
    const exams = Object.keys(orgData);
    if (exams.length > 0 && !orgData[pyqState.currentExam]) {
      pyqState.currentExam = exams[0];
    }
  } catch (err) {
    console.error("Failed to load PYQ metadata", err);
  }
}

function renderExamTabs() {
  const container = document.getElementById("pyq-exam-tabs");
  container.innerHTML = "";
  const orgData = pyqState.meta[pyqState.currentOrg] || {};

  Object.keys(orgData).forEach((exam) => {
    const info = orgData[exam];
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pyq-exam-tab" + (exam === pyqState.currentExam ? " active" : "");
    btn.innerHTML = `${pyqState.currentOrg} ${exam} <span class="pyq-count-chip">${info.total_tests}</span>`;
    btn.addEventListener("click", async () => {
      pyqState.currentExam = exam;
      pyqState.selectedYear = "All";
      pyqState.selectedTier = "All";
      document.getElementById("pyq-tier-select").value = "All";
      renderExamTabs();
      populateYearSelect();
      if (pyqState.currentMode === "sectional") {
        await loadSections();
      }
      await fetchTests();
    });
    container.appendChild(btn);
  });
}

function populateYearSelect() {
  const yearSel = document.getElementById("pyq-year-select");
  const orgData = pyqState.meta[pyqState.currentOrg] || {};
  const examInfo = orgData[pyqState.currentExam] || { years: [] };

  yearSel.innerHTML = "";
  const years = examInfo.years || [];
  if (years.length > 0 && pyqState.selectedYear === "All") {
    // Default to latest year for fast loading
    pyqState.selectedYear = String(years[0]);
  }

  years.forEach((yr) => {
    const opt = document.createElement("option");
    opt.value = String(yr);
    opt.textContent = `Year: ${yr}`;
    if (String(yr) === pyqState.selectedYear) opt.selected = true;
    yearSel.appendChild(opt);
  });

  const allOpt = document.createElement("option");
  allOpt.value = "All";
  allOpt.textContent = "All Years";
  if (pyqState.selectedYear === "All") allOpt.selected = true;
  yearSel.appendChild(allOpt);
}

async function loadSections() {
  const bar = document.getElementById("pyq-section-bar");
  bar.innerHTML = "<span style='font-size:12px;color:var(--muted);'>Loading sections...</span>";
  try {
    const res = await fetch(`/api/pyq/sections?exam_name=${encodeURIComponent(pyqState.currentExam)}`);
    const data = await res.json();
    pyqState.sectionsList = data.sections || [];
    bar.innerHTML = "";

    if (pyqState.sectionsList.length === 0) {
      pyqState.currentSection = null;
      bar.innerHTML = "<span style='font-size:12px;color:var(--muted);'>No sectional papers found.</span>";
      return;
    }

    if (
      !pyqState.currentSection ||
      !pyqState.sectionsList.some((s) => s.section_name === pyqState.currentSection)
    ) {
      pyqState.currentSection = pyqState.sectionsList[0].section_name;
    }

    pyqState.sectionsList.forEach((sec) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "seg-pill" + (sec.section_name === pyqState.currentSection ? " active" : "");
      btn.textContent = `${sec.display_title} (25 Qs)`;
      btn.addEventListener("click", async () => {
        pyqState.currentSection = sec.section_name;
        bar.querySelectorAll(".seg-pill").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        await fetchTests();
      });
      bar.appendChild(btn);
    });
  } catch (err) {
    console.error("Failed to load sections", err);
  }
}

async function fetchTests() {
  const listEl = document.getElementById("pyq-list");
  listEl.innerHTML = "<div style='font-size:13px;color:var(--muted);padding:14px 0;'>Loading papers...</div>";

  const params = new URLSearchParams({
    org: pyqState.currentOrg,
    exam: pyqState.currentExam,
  });
  if (pyqState.selectedYear !== "All") params.set("year", pyqState.selectedYear);
  if (pyqState.selectedTier !== "All") params.set("tier", pyqState.selectedTier);
  if (pyqState.currentMode === "sectional" && pyqState.currentSection) {
    params.set("section", pyqState.currentSection);
  }

  try {
    const res = await fetch(`/api/pyq/tests?${params.toString()}`);
    if (!res.ok) throw new Error("Failed to fetch tests");
    const data = await res.json();
    pyqState.tests = data.tests || [];
    renderList();
  } catch (err) {
    console.error(err);
    listEl.innerHTML = "<div style='font-size:13px;color:#ff375f;padding:14px 0;'>Failed to load papers.</div>";
  }
}

function renderList() {
  const listEl = document.getElementById("pyq-list");
  const q = pyqState.searchQuery.trim().toLowerCase();

  const filtered = pyqState.tests.filter((t) => {
    if (pyqState.selectedStatus === "Attempted" && t.status !== "completed") return false;
    if (pyqState.selectedStatus === "Unattempted" && t.status === "completed") return false;
    if (q && !t.name.toLowerCase().includes(q)) return false;
    return true;
  });

  if (filtered.length === 0) {
    listEl.innerHTML =
      "<div style='font-size:13px;color:var(--muted);padding:16px 0;'>No papers match the selected filters.</div>";
    return;
  }

  listEl.innerHTML = filtered
    .map((test) => {
      const testUrl =
        pyqState.currentMode === "sectional" && pyqState.currentSection
          ? `/tests/${test.test_id}?type=pyq&section=${encodeURIComponent(pyqState.currentSection)}`
          : `/tests/${test.test_id}?type=pyq`;

      const tierLabel = test.tier ? `Tier ${test.tier === 1 ? "I" : test.tier === 2 ? "II" : test.tier}` : "";
      const isDone = test.status === "completed";
      const isProg = test.status === "in_progress";

      const statusBadge = isDone
        ? `<span class="pyq-badge done">Attempted &bull; ${test.user_score !== null ? test.user_score : "-"} / ${test.total_marks}</span>`
        : isProg
        ? `<span class="pyq-badge" style="color:#ffc01e;">In Progress</span>`
        : "";

      const actionsHtml = isDone
        ? `<a href="/analysis/${test.attempt_id}" class="btn-secondary">Analysis</a>
           <a href="${testUrl}" class="btn-primary">Retake</a>`
        : `<a href="${testUrl}" class="btn-primary">${isProg ? "Resume" : "Start Test"}</a>`;

      return `
        <div class="pyq-row">
          <div>
            <div class="pyq-row-title">${test.name}</div>
            <div class="pyq-row-badges">
              ${tierLabel ? `<span class="pyq-badge">${tierLabel}</span>` : ""}
              ${test.year ? `<span class="pyq-badge">${test.year}</span>` : ""}
              <span class="pyq-badge">${test.total_questions} Qs &bull; ${test.duration_minutes} Mins &bull; ${test.total_marks} Marks</span>
              ${statusBadge}
            </div>
          </div>
          <div class="pyq-row-actions">
            ${actionsHtml}
          </div>
        </div>
      `;
    })
    .join("");
}

// Mode toggle (Full vs Sectional)
document.querySelectorAll("#pyq-mode-pills .seg-pill").forEach((btn) => {
  btn.addEventListener("click", async () => {
    document.querySelectorAll("#pyq-mode-pills .seg-pill").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    pyqState.currentMode = btn.dataset.mode;

    const secBar = document.getElementById("pyq-section-bar");
    if (pyqState.currentMode === "sectional") {
      secBar.style.display = "flex";
      await loadSections();
    } else {
      secBar.style.display = "none";
      pyqState.currentSection = null;
    }
    await fetchTests();
  });
});

document.getElementById("pyq-year-select").addEventListener("change", (e) => {
  pyqState.selectedYear = e.target.value;
  fetchTests();
});

document.getElementById("pyq-tier-select").addEventListener("change", (e) => {
  pyqState.selectedTier = e.target.value;
  fetchTests();
});

document.getElementById("pyq-status-select").addEventListener("change", (e) => {
  pyqState.selectedStatus = e.target.value;
  renderList();
});

document.getElementById("pyq-search-input").addEventListener("input", (e) => {
  pyqState.searchQuery = e.target.value;
  renderList();
});
