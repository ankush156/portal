document.addEventListener("DOMContentLoaded", () => {
  let hierarchyData = null;
  let allSessions = [];

  const subjectSelect = document.getElementById("subject");
  const subSubjectSelect = document.getElementById("sub-subject");
  const topicSelect = document.getElementById("topic");
  const subTopicSelect = document.getElementById("sub-topic");
  const startBtn = document.getElementById("start-practice-btn");
  const sessionsStack = document.getElementById("sessions-stack");
  const searchInput = document.getElementById("searchInput");
  const snapshotPeriod = document.getElementById("snapshotPeriod");
  const subjectChecksEl = document.getElementById("subjectChecks");
  const themeBtn = document.getElementById("themeToggle");

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function syncThemeUI() {
    const isDark = localStorage.getItem("portal_theme") === "dark";
    document.documentElement.classList.toggle("dark", isDark);
    if (themeBtn) themeBtn.textContent = isDark ? "☀️ Light Mode" : "🌙 Dark Mode";
  }
  syncThemeUI();
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const nextDark = !document.documentElement.classList.contains("dark");
      localStorage.setItem("portal_theme", nextDark ? "dark" : "light");
      syncThemeUI();
    });
  }

  async function fetchHierarchy() {
    const response = await fetch("/api/hierarchy");
    if (!response.ok) throw new Error("Failed to load hierarchy");
    return response.json();
  }

  function fillSelect(selectEl, rows, idKey, nameKey, placeholder) {
    selectEl.innerHTML = "";
    const placeholderOption = document.createElement("option");
    placeholderOption.textContent = placeholder;
    placeholderOption.value = "";
    selectEl.appendChild(placeholderOption);

    rows.forEach((row) => {
      const el = document.createElement("option");
      el.textContent = row[nameKey];
      el.value = row[idKey];
      selectEl.appendChild(el);
    });
    selectEl.disabled = rows.length === 0;
  }

  function resetBelow(level) {
    if (level <= 2) fillSelect(subSubjectSelect, [], "subSubjectId", "name", "Select sub subject");
    if (level <= 3) fillSelect(topicSelect, [], "topicId", "name", "Select topic");
    if (level <= 4) fillSelect(subTopicSelect, [], "subTopicId", "name", "Select sub topic");
  }

  subjectSelect.addEventListener("change", () => {
    resetBelow(2);
    if (!hierarchyData) return;
    const subs = hierarchyData.subSubjects.filter((s) => s.subjectId === Number(subjectSelect.value));
    fillSelect(subSubjectSelect, subs, "subSubjectId", "name", "Choose sub subject");
  });

  subSubjectSelect.addEventListener("change", () => {
    resetBelow(3);
    if (!hierarchyData) return;
    const topics = hierarchyData.topics.filter((t) => t.subSubjectId === Number(subSubjectSelect.value));
    fillSelect(topicSelect, topics, "topicId", "name", "Choose topic");
  });

  topicSelect.addEventListener("change", () => {
    resetBelow(4);
    if (!hierarchyData) return;
    const subtopics = hierarchyData.subTopics.filter((st) => st.topicId === Number(topicSelect.value));
    fillSelect(subTopicSelect, subtopics, "subTopicId", "name", "Choose sub topic");
  });

  startBtn.addEventListener("click", async () => {
    if (!subjectSelect.value && !subSubjectSelect.value && !topicSelect.value && !subTopicSelect.value) {
      alert("Please select at least one level from the hierarchy.");
      return;
    }

    const payload = {
      subjectId: subjectSelect.value ? Number(subjectSelect.value) : null,
      subSubjectId: subSubjectSelect.value ? Number(subSubjectSelect.value) : null,
      topicId: topicSelect.value ? Number(topicSelect.value) : null,
      subTopicId: subTopicSelect.value ? Number(subTopicSelect.value) : null,
    };

    startBtn.disabled = true;
    startBtn.textContent = "Generating...";

    try {
      const res = await fetch("/api/practice/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || "Failed to generate practice session");
      }

      const data = await res.json();
      if (!data.questions || data.questions.length === 0) {
        alert("No questions found for this selection.");
        return;
      }

      sessionStorage.setItem("practiceQuestions", JSON.stringify(data.questions));
      window.location.href = `/practice/session/${data.sessionId}`;
    } catch (err) {
      console.error(err);
      alert(err.message);
    } finally {
      startBtn.disabled = false;
      startBtn.textContent = "Start Practice (25 Qs) →";
    }
  });

  function getAccPct(session) {
    if (!session.totalQuestions || session.correctCount === null || session.correctCount === undefined) return 0;
    return Math.round((session.correctCount / session.totalQuestions) * 100);
  }

  function getTier(acc) {
    if (acc >= 70) return { key: "high", cls: "" };
    if (acc >= 40) return { key: "mid", cls: "tier-mid" };
    return { key: "low", cls: "tier-low" };
  }

  function getDaysAgo(startedAt) {
    if (!startedAt) return 999;
    const d = new Date(startedAt);
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfItem = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.max(0, Math.round((startOfToday - startOfItem) / 86400000));
  }

  function fmtTime(sec) {
    if (!sec) return "0s";
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  }

  function updateFilterCounts() {
    const subjCounts = {};
    const accCounts = { high: 0, mid: 0, low: 0 };

    allSessions.forEach((s) => {
      const subj = s.subjectName || "Mixed / Custom";
      subjCounts[subj] = (subjCounts[subj] || 0) + 1;
      accCounts[getTier(getAccPct(s)).key] += 1;
    });

    document.getElementById("cnt-high").textContent = accCounts.high;
    document.getElementById("cnt-mid").textContent = accCounts.mid;
    document.getElementById("cnt-low").textContent = accCounts.low;

    subjectChecksEl.innerHTML = "";
    Object.entries(subjCounts)
      .sort((a, b) => b[1] - a[1])
      .forEach(([subj, cnt]) => {
        const label = document.createElement("label");
        label.className = "check-item";
        label.innerHTML = `
          <span><input type="checkbox" class="subj-check" value="${escapeHtml(subj)}"> ${escapeHtml(subj)}</span>
          <span class="check-count">${cnt}</span>
        `;
        label.querySelector("input").addEventListener("change", renderSessions);
        subjectChecksEl.appendChild(label);
      });
  }

  function updateSnapshot() {
    const p = snapshotPeriod.value;
    const maxDays = p === "day" ? 0 : p === "week" ? 7 : 30;
    const items = allSessions.filter((s) => getDaysAgo(s.startedAt) <= maxDays);

    document.getElementById("snapSessions").textContent = items.length;
    document.getElementById("snapQuestions").textContent = items.reduce((a, b) => a + (Number(b.totalQuestions) || 0), 0);
    const totalSec = items.reduce((a, b) => a + (Number(b.totalTimeSeconds) || 0), 0);
    document.getElementById("snapTime").textContent = `${Math.round(totalSec / 60)}m`;
    document.getElementById("snapAcc").textContent = items.length
      ? `${Math.round(items.reduce((a, b) => a + getAccPct(b), 0) / items.length)}%`
      : "--";
  }

  function renderSessions() {
    if (!allSessions.length) {
      sessionsStack.innerHTML = `<div class="empty-state">No recent practice sessions found.</div>`;
      return;
    }

    const q = searchInput.value.trim().toLowerCase();
    const subjChecked = [...document.querySelectorAll(".subj-check:checked")].map((c) => c.value);
    const accChecked = [...document.querySelectorAll(".acc-check:checked")].map((c) => c.value);

    const list = allSessions.filter((s) => {
      const subj = s.subjectName || "Mixed / Custom";
      if (q && !subj.toLowerCase().includes(q)) return false;
      if (subjChecked.length && !subjChecked.includes(subj)) return false;
      if (accChecked.length && !accChecked.includes(getTier(getAccPct(s)).key)) return false;
      return true;
    });

    if (!list.length) {
      sessionsStack.innerHTML = `<div class="empty-state">No practice sessions match your current filters.</div>`;
      return;
    }

    sessionsStack.innerHTML = list
      .map((session) => {
        const subj = session.subjectName || "Mixed / Custom";
        const acc = getAccPct(session);
        const tier = getTier(acc);
        const dateStr = session.startedAt
          ? new Date(session.startedAt).toLocaleString([], {
              year: "numeric",
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })
          : "Unknown Date";
        const correct = session.correctCount !== null && session.correctCount !== undefined ? session.correctCount : "-";

        return `
          <article class="session-card ${tier.cls}">
            <div class="card-top">
              <div class="session-main">
                <div class="session-badges">
                  <span class="subj-badge">${escapeHtml(subj)}</span>
                  <span class="date-text">${escapeHtml(dateStr)}</span>
                </div>
                <div class="session-stats">
                  <div>${escapeHtml(session.totalQuestions)} <span>Questions</span></div>
                  <div>${escapeHtml(correct)} <span>Correct</span></div>
                  <div>${escapeHtml(fmtTime(session.totalTimeSeconds))} <span>Time</span></div>
                </div>
              </div>
              <div class="card-right">
                <span class="acc-pill">${acc}% Acc</span>
                <a class="btn btn-review" href="/practice/session/${encodeURIComponent(session.sessionId)}?mode=analysis">Review →</a>
              </div>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width: ${acc}%"></div>
            </div>
          </article>
        `;
      })
      .join("");
  }

  async function fetchRecentSessions() {
    try {
      const res = await fetch("/api/practice/sessions");
      if (!res.ok) throw new Error("Failed to load sessions");
      const data = await res.json();
      allSessions = data.sessions || [];
      updateFilterCounts();
      updateSnapshot();
      renderSessions();
    } catch (err) {
      console.error(err);
      sessionsStack.innerHTML = `<div class="empty-state">Failed to load sessions. Please refresh.</div>`;
    }
  }

  searchInput.addEventListener("input", renderSessions);
  snapshotPeriod.addEventListener("change", updateSnapshot);
  document.querySelectorAll(".acc-check").forEach((c) => c.addEventListener("change", renderSessions));
  document.getElementById("resetBtn").addEventListener("click", () => {
    document.querySelectorAll(".subj-check, .acc-check").forEach((c) => (c.checked = false));
    searchInput.value = "";
    renderSessions();
  });

  async function init() {
    subjectSelect.innerHTML = "<option>Loading...</option>";
    subjectSelect.disabled = true;
    resetBelow(1);

    try {
      hierarchyData = await fetchHierarchy();
      fillSelect(subjectSelect, hierarchyData.subjects, "subjectId", "name", "Choose subject");
    } catch (err) {
      console.error(err);
      subjectSelect.innerHTML = "<option>Error loading subjects</option>";
    }

    fetchRecentSessions();
  }

  init();
});
