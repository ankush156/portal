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
  const modalOverlay = document.getElementById("modal-overlay");
  const createModal = document.getElementById("create-modal");
  const modalClose = document.getElementById("modal-close");
  const modalCancel = document.getElementById("modal-cancel");
  const modalSave = document.getElementById("modal-save");
  const fieldName = document.getElementById("field-name");
  const fieldSubject = document.getElementById("field-subject");
  const fieldCategory = document.getElementById("field-category");
  const modalError = document.getElementById("modal-error");
  const subjectSuggestions = document.getElementById("subject-suggestions");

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
  };

  function getEmoji(subject) {
    return subjectEmojis[(subject || "").toLowerCase()] || "✍️";
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getSizeBucket(q) {
    const num = Number(q) || 0;
    if (num === 0) return "empty";
    if (num <= 20) return "small";
    if (num <= 40) return "medium";
    return "large";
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
      const [hpRes, hierRes] = await Promise.all([
        fetch("/api/hand-pick"),
        fetch("/api/hierarchy"),
      ]);
      if (!hpRes.ok) throw new Error(`Server error ${hpRes.status}`);
      const data = await hpRes.json();
      allTests = data.custom_tests || [];

      subjectSuggestions.innerHTML = "";
      if (hierRes.ok) {
        const hierData = await hierRes.json();
        (hierData.subjects || []).forEach((s) => {
          const opt = document.createElement("option");
          opt.value = s.name;
          subjectSuggestions.appendChild(opt);
        });
      }

      const catSuggestions = document.getElementById("category-suggestions");
      if (catSuggestions) {
        catSuggestions.innerHTML = "";
        (data.categories || []).forEach((c) => {
          const opt = document.createElement("option");
          opt.value = c;
          catSuggestions.appendChild(opt);
        });
      }

      render();
    } catch (err) {
      console.error("Failed to fetch hand-pick tests:", err);
      emptyState.style.display = "block";
      emptyState.querySelector(".empty-sub").textContent = "Failed to load. Please refresh.";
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

  function updateSummary(subjList) {
    const totalQs = subjList.reduce((s, t) => s + (Number(t.total_questions) || 0), 0);
    const ready = subjList.filter((t) => (Number(t.total_questions) || 0) > 0).length;
    const empty = subjList.length - ready;

    document.getElementById("kpiTests").textContent = subjList.length;
    document.getElementById("kpiQuestions").textContent = totalQs;
    document.getElementById("kpiReady").textContent = ready;
    document.getElementById("kpiEmpty").textContent = empty;

    document.getElementById("cnt-empty").textContent = subjList.filter((t) => getSizeBucket(t.total_questions) === "empty").length;
    document.getElementById("cnt-small").textContent = subjList.filter((t) => getSizeBucket(t.total_questions) === "small").length;
    document.getElementById("cnt-medium").textContent = subjList.filter((t) => getSizeBucket(t.total_questions) === "medium").length;
    document.getElementById("cnt-large").textContent = subjList.filter((t) => getSizeBucket(t.total_questions) === "large").length;
  }

  function render() {
    if (!allTests.length) {
      subjectGrid.innerHTML = "";
      tabsWrap.innerHTML = "";
      cardsList.innerHTML = "";
      emptyState.style.display = "block";
      updateSummary([]);
      return;
    }

    emptyState.style.display = "none";
    buildSubjectStrip();

    const subjList =
      activeSubject === "All"
        ? allTests
        : allTests.filter((t) => t.subject_name === activeSubject);

    buildCategoryTabs(subjList);
    updateSummary(subjList);

    const q = searchInput.value.trim().toLowerCase();
    const sizeChecked = [...document.querySelectorAll(".size-check:checked")].map((c) => c.value);
    const sortMode = sortSelect.value;

    let filtered = subjList.filter((t) => {
      if (activeCategory !== "All" && t.category !== activeCategory) return false;
      if (q && !(t.name || "").toLowerCase().includes(q) && !(t.category || "").toLowerCase().includes(q)) return false;
      if (sizeChecked.length && !sizeChecked.includes(getSizeBucket(t.total_questions))) return false;
      return true;
    });

    if (sortMode === "qs_desc") filtered.sort((a, b) => (b.total_questions || 0) - (a.total_questions || 0));
    if (sortMode === "qs_asc") filtered.sort((a, b) => (a.total_questions || 0) - (b.total_questions || 0));

    cardsList.innerHTML = "";
    if (!filtered.length) {
      cardsList.innerHTML = `<div class="empty-state">No hand-picked tests match your current filters.</div>`;
      return;
    }

    filtered.forEach((t) => {
      const qs = Number(t.total_questions) || 0;
      const card = document.createElement("article");
      card.className = `pick-card ${qs > 0 ? "ready" : ""}`.trim();

      card.innerHTML = `
        <div class="pick-info">
          <div class="pick-title">${escapeHtml(t.name)}</div>
          <div class="pick-meta">
            <span class="subj-badge">${escapeHtml(t.subject_name)}</span>
            <span class="cat-badge">${escapeHtml(t.category)}</span>
            <span>📄 ${qs} Question${qs !== 1 ? "s" : ""}</span>
          </div>
        </div>
        <div class="pick-actions">
          <button type="button" class="btn btn-primary open-btn">Open →</button>
          <button type="button" class="btn btn-del del-btn" title="Delete custom test">🗑</button>
        </div>
      `;

      card.querySelector(".open-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        window.location.href = `/hand-pick/${t.custom_mock_test_id}`;
      });

      card.querySelector(".del-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        showDeleteConfirm(t.custom_mock_test_id, t.name);
      });

      card.addEventListener("click", () => {
        window.location.href = `/hand-pick/${t.custom_mock_test_id}`;
      });

      cardsList.appendChild(card);
    });
  }

  // Create modal
  function openModal() {
    fieldName.value = "";
    fieldSubject.value = "";
    fieldCategory.value = "";
    modalError.textContent = "";
    modalSave.disabled = false;
    modalOverlay.classList.add("open");
    createModal.classList.add("open");
    fieldName.focus();
  }

  function closeModal() {
    modalOverlay.classList.remove("open");
    createModal.classList.remove("open");
  }

  addBtn.addEventListener("click", openModal);
  modalClose.addEventListener("click", closeModal);
  modalCancel.addEventListener("click", closeModal);
  modalOverlay.addEventListener("click", closeModal);

  modalSave.addEventListener("click", async () => {
    const name = fieldName.value.trim();
    const subject = fieldSubject.value.trim();
    const category = fieldCategory.value.trim();

    if (!name || !subject || !category) {
      modalError.textContent = "Please fill in all three fields.";
      return;
    }

    modalSave.disabled = true;
    modalError.textContent = "";
    try {
      const res = await fetch("/api/hand-pick", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, subject, category }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Failed to create test.");

      closeModal();
      window.location.href = `/hand-pick/${data.custom_mock_test_id}`;
    } catch (err) {
      modalError.textContent = err.message;
      modalSave.disabled = false;
    }
  });

  // Delete confirm modal
  function showDeleteConfirm(id, name) {
    pendingDeleteId = id;
    confirmSub.textContent = `"${name}" will be permanently deleted.`;
    confirmOverlay.classList.add("open");
  }

  confirmCancel.addEventListener("click", () => {
    confirmOverlay.classList.remove("open");
    pendingDeleteId = null;
  });

  confirmDelete.addEventListener("click", async () => {
    if (!pendingDeleteId) return;
    try {
      const res = await fetch(`/api/hand-pick/${pendingDeleteId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete.");
      confirmOverlay.classList.remove("open");
      pendingDeleteId = null;
      await fetchTests();
    } catch (err) {
      console.error(err);
    }
  });

  // Filter & Sort events
  searchInput.addEventListener("input", render);
  sortSelect.addEventListener("change", render);
  document.querySelectorAll(".size-check").forEach((c) => c.addEventListener("change", render));
  document.getElementById("resetBtn").addEventListener("click", () => {
    document.querySelectorAll(".size-check").forEach((c) => (c.checked = false));
    searchInput.value = "";
    sortSelect.value = "default";
    activeCategory = "All";
    render();
  });

  fetchTests();
});
