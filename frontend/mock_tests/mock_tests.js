document.addEventListener("DOMContentLoaded", () => {
  let allTests = [];
  let activeSubject = "All";
  let activeCategory = "All";
  let pendingDeleteId = null;

  const subjectGrid = document.getElementById("subject-grid");
  const tabsWrap = document.getElementById("tabs-wrap");
  const cardsList = document.getElementById("cards-list");
  const emptyState = document.getElementById("empty-state");
  const searchInput = document.getElementById("searchInput");
  const sortSelect = document.getElementById("sortSelect");
  const themeBtn = document.getElementById("themeToggle");

  const addBtn = document.getElementById("add-btn");
  const panelOverlay = document.getElementById("panel-overlay");
  const uploadPanel = document.getElementById("upload-panel");
  const panelClose = document.getElementById("panel-close");
  const panelCancel = document.getElementById("panel-cancel");
  const panelSave = document.getElementById("panel-save");
  const jsonTextarea = document.getElementById("json-textarea");
  const panelError = document.getElementById("panel-error");

  const confirmOverlay = document.getElementById("confirm-overlay");
  const confirmSub = document.getElementById("confirm-sub");
  const confirmCancel = document.getElementById("confirm-cancel");
  const confirmDelete = document.getElementById("confirm-delete");

  const subjectEmojis = {
    english: "📝",
    maths: "🔢",
    math: "🔢",
    "quantitative aptitude": "🔢",
    science: "🔬",
    history: "📜",
    geography: "🌍",
    physics: "⚛️",
    chemistry: "🧪",
    biology: "🧬",
    reasoning: "🧠",
    gk: "🌐",
    "general awareness": "🌍",
    computer: "💻",
    "computer science": "💻",
  };

  function getEmoji(subject) {
    return subjectEmojis[(subject || "").toLowerCase()] || "📋";
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getLengthBucket(q) {
    const num = Number(q) || 0;
    if (num <= 25) return "short";
    if (num <= 50) return "medium";
    return "long";
  }

  // Theme sync with portal_theme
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

  async function fetchTests() {
    try {
      const res = await fetch("/api/mock-tests");
      if (!res.ok) throw new Error(`Server error ${res.status}`);
      const data = await res.json();
      allTests = data.mock_tests || [];
      render();
    } catch (err) {
      console.error("Failed to fetch mock tests:", err);
      emptyState.style.display = "block";
      emptyState.querySelector(".empty-sub").textContent = "Failed to load mock tests. Please refresh the page.";
    }
  }

  function buildSubjectStrip() {
    const counts = {};
    allTests.forEach((t) => {
      counts[t.subject_name] = (counts[t.subject_name] || 0) + 1;
    });

    const pills = [
      { name: "All", label: "All Subjects", count: allTests.length, icon: "📚" },
      ...Object.entries(counts).map(([s, c]) => ({
        name: s,
        label: s,
        count: c,
        icon: getEmoji(s),
      })),
    ];

    subjectGrid.innerHTML = "";
    pills.forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `subj-pill ${activeSubject === p.name ? "active" : ""}`;
      btn.innerHTML = `<span>${p.icon} ${escapeHtml(p.label)}</span><span class="pill-cnt">${p.count}</span>`;
      btn.addEventListener("click", () => {
        activeSubject = p.name;
        activeCategory = "All";
        render();
      });
      subjectGrid.appendChild(btn);
    });
  }

  function buildCategoryTabs(subjList) {
    const cats = {};
    subjList.forEach((t) => {
      cats[t.category] = (cats[t.category] || 0) + 1;
    });

    const tabs = [
      { name: "All", count: subjList.length },
      ...Object.entries(cats).map(([c, n]) => ({ name: c, count: n })),
    ];

    tabsWrap.innerHTML = "";
    tabs.forEach((t) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `cat-tab ${activeCategory === t.name ? "active" : ""}`;
      btn.textContent = `${t.name} (${t.count})`;
      btn.addEventListener("click", () => {
        activeCategory = t.name;
        render();
      });
      tabsWrap.appendChild(btn);
    });
  }

  function updateSnapshotAndCounts(subjList) {
    const done = subjList.filter((t) => (t.attempt_count || 0) > 0).length;
    const pending = subjList.length - done;
    const pct = subjList.length ? Math.round((done / subjList.length) * 100) : 0;

    document.getElementById("kpiTotal").textContent = subjList.length;
    document.getElementById("kpiDone").textContent = done;
    document.getElementById("kpiPending").textContent = pending;
    document.getElementById("kpiPct").textContent = `${pct}%`;

    document.getElementById("cnt-attempted").textContent = done;
    document.getElementById("cnt-pending").textContent = pending;
    document.getElementById("cnt-short").textContent = subjList.filter((t) => getLengthBucket(t.total_questions) === "short").length;
    document.getElementById("cnt-medium").textContent = subjList.filter((t) => getLengthBucket(t.total_questions) === "medium").length;
    document.getElementById("cnt-long").textContent = subjList.filter((t) => getLengthBucket(t.total_questions) === "long").length;
  }

  function render() {
    if (!allTests.length) {
      subjectGrid.innerHTML = "";
      tabsWrap.innerHTML = "";
      cardsList.innerHTML = "";
      emptyState.style.display = "block";
      updateSnapshotAndCounts([]);
      return;
    }

    emptyState.style.display = "none";
    buildSubjectStrip();

    const subjList =
      activeSubject === "All"
        ? allTests
        : allTests.filter((t) => t.subject_name === activeSubject);

    buildCategoryTabs(subjList);
    updateSnapshotAndCounts(subjList);

    const q = searchInput.value.trim().toLowerCase();
    const statusChecked = [...document.querySelectorAll(".status-check:checked")].map((c) => c.value);
    const lenChecked = [...document.querySelectorAll(".len-check:checked")].map((c) => c.value);
    const sortMode = sortSelect.value;

    let filtered = subjList.filter((t) => {
      if (activeCategory !== "All" && t.category !== activeCategory) return false;
      if (q && !(t.mock_name || "").toLowerCase().includes(q) && !(t.category || "").toLowerCase().includes(q)) return false;
      const st = (t.attempt_count || 0) > 0 ? "attempted" : "pending";
      if (statusChecked.length && !statusChecked.includes(st)) return false;
      if (lenChecked.length && !lenChecked.includes(getLengthBucket(t.total_questions))) return false;
      return true;
    });

    if (sortMode === "unattempted") filtered.sort((a, b) => (a.attempt_count || 0) - (b.attempt_count || 0));
    if (sortMode === "qs_desc") filtered.sort((a, b) => (b.total_questions || 0) - (a.total_questions || 0));
    if (sortMode === "qs_asc") filtered.sort((a, b) => (a.total_questions || 0) - (b.total_questions || 0));

    cardsList.innerHTML = "";
    if (!filtered.length) {
      cardsList.innerHTML = `<div class="empty-state">No mock tests match your current filters.</div>`;
      return;
    }

    filtered.forEach((t) => {
      const hasAttempt = (t.attempt_count || 0) > 0;
      const card = document.createElement("article");
      card.className = `mock-card ${hasAttempt ? "attempted" : ""}`.trim();

      card.innerHTML = `
        <div class="mock-info">
          <div class="mock-title">${escapeHtml(t.mock_name)}</div>
          <div class="mock-meta">
            <span class="cat-badge">${escapeHtml(t.category)}</span>
            <span>📄 ${escapeHtml(t.total_questions)} Questions</span>
            <span class="status-pill ${hasAttempt ? "done" : ""}">
              ${hasAttempt ? `✓ ${t.attempt_count} attempt${t.attempt_count > 1 ? "s" : ""}` : "Not attempted"}
            </span>
          </div>
        </div>
        <div class="mock-actions"></div>
      `;

      const actions = card.querySelector(".mock-actions");
      if (hasAttempt) {
        const reBtn = document.createElement("button");
        reBtn.type = "button";
        reBtn.className = "btn btn-reattempt";
        reBtn.textContent = "Reattempt →";
        reBtn.addEventListener("click", () => handleCardAction("reattempt", t));

        const anaBtn = document.createElement("button");
        anaBtn.type = "button";
        anaBtn.className = "btn";
        anaBtn.textContent = "Analysis";
        anaBtn.addEventListener("click", () => handleCardAction("analysis", t));

        actions.appendChild(reBtn);
        actions.appendChild(anaBtn);
      } else {
        const startBtn = document.createElement("button");
        startBtn.type = "button";
        startBtn.className = "btn btn-primary";
        startBtn.textContent = "Attempt →";
        startBtn.addEventListener("click", () => handleCardAction("start", t));
        actions.appendChild(startBtn);
      }

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-del";
      delBtn.title = "Delete mock test";
      delBtn.textContent = "🗑";
      delBtn.addEventListener("click", () => handleCardAction("delete", t));
      actions.appendChild(delBtn);

      cardsList.appendChild(card);
    });
  }

  async function handleCardAction(action, t) {
    if (action === "start" || action === "reattempt") {
      if (action === "reattempt") {
        if (!confirm("Are you sure you want to start a new reattempt for this mock test?")) return;
      }
      try {
        const res = await fetch(`/api/mock-tests/${t.mock_test_id}/start`, { method: "POST" });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          alert(err.detail || `Failed to start mock test (${res.status}).`);
          return;
        }
        const data = await res.json();
        if (data.test_id) {
          window.location.href = `/tests/${data.test_id}?attemptNo=${data.next_attempt_no || 1}`;
        }
      } catch (err) {
        alert("Network error: " + err.message);
      }
    } else if (action === "analysis") {
      if (t.latest_attempt_id) {
        window.location.href = `/analysis/${t.latest_attempt_id}`;
      } else if (t.latest_test_id) {
        window.location.href = `/tests/${t.latest_test_id}?attemptNo=1`;
      } else {
        alert("Analysis is not available for this test yet. Please attempt it first.");
      }
    } else if (action === "delete") {
      pendingDeleteId = t.mock_test_id;
      const hasAttempt = (t.attempt_count || 0) > 0;
      confirmSub.textContent = hasAttempt
        ? `"${t.mock_name}" has attempts. It will be hidden but your history stays intact.`
        : `"${t.mock_name}" has no attempts and will be permanently deleted.`;
      confirmOverlay.classList.add("open");
    }
  }

  // Delete confirm modal
  confirmCancel.addEventListener("click", () => {
    confirmOverlay.classList.remove("open");
    pendingDeleteId = null;
  });

  confirmDelete.addEventListener("click", async () => {
    if (!pendingDeleteId) return;
    confirmDelete.disabled = true;
    confirmDelete.textContent = "Deleting...";
    try {
      const res = await fetch(`/api/mock-tests/${pendingDeleteId}`, { method: "DELETE" });
      if (res.ok) {
        confirmOverlay.classList.remove("open");
        pendingDeleteId = null;
        await fetchTests();
      } else {
        alert("Failed to delete mock test.");
      }
    } catch (err) {
      alert("Network error: " + err.message);
    } finally {
      confirmDelete.disabled = false;
      confirmDelete.textContent = "Delete";
    }
  });

  // Upload Panel
  function openPanel() {
    panelOverlay.classList.add("open");
    uploadPanel.classList.add("open");
    jsonTextarea.value = "";
    panelError.classList.remove("visible");
    panelError.textContent = "";
    panelSave.disabled = false;
    panelSave.textContent = "✓ Save Mock Test";
  }

  function closePanel() {
    panelOverlay.classList.remove("open");
    uploadPanel.classList.remove("open");
  }

  addBtn.addEventListener("click", openPanel);
  panelClose.addEventListener("click", closePanel);
  panelCancel.addEventListener("click", closePanel);
  panelOverlay.addEventListener("click", closePanel);

  panelSave.addEventListener("click", async () => {
    panelError.classList.remove("visible");
    let parsed;
    try {
      parsed = JSON.parse(jsonTextarea.value.trim());
    } catch (e) {
      panelError.textContent = "Invalid JSON. Please check the format and try again.";
      panelError.classList.add("visible");
      return;
    }

    panelSave.disabled = true;
    panelSave.textContent = "Saving...";
    try {
      const res = await fetch("/api/mock-tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ json_data: parsed }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.detail || "Server error");

      closePanel();
      await fetchTests();
      if (result.mock_test_id) {
        const newTest = allTests.find((t) => t.mock_test_id === result.mock_test_id);
        if (newTest) {
          activeSubject = newTest.subject_name;
          activeCategory = "All";
          render();
        }
      }
    } catch (err) {
      panelError.textContent = err.message || "Failed to save. Please try again.";
      panelError.classList.add("visible");
      panelSave.disabled = false;
      panelSave.textContent = "✓ Save Mock Test";
    }
  });

  // Filter & Sort events
  searchInput.addEventListener("input", render);
  sortSelect.addEventListener("change", render);
  document.querySelectorAll(".status-check, .len-check").forEach((c) => c.addEventListener("change", render));
  document.getElementById("resetBtn").addEventListener("click", () => {
    document.querySelectorAll(".status-check, .len-check").forEach((c) => (c.checked = false));
    searchInput.value = "";
    sortSelect.value = "default";
    activeCategory = "All";
    render();
  });

  fetchTests();
});
