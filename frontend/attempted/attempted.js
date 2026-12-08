document.addEventListener("DOMContentLoaded", () => {
  const container = document.getElementById("attempts-container");
  const activeChipsBar = document.getElementById("activeChipsBar");
  const searchInput = document.getElementById("searchInput");
  const sortSelect = document.getElementById("sortSelect");
  const snapshotPeriod = document.getElementById("snapshotPeriod");
  const subjectChecksEl = document.getElementById("subjectChecks");
  const loadingMoreState = document.getElementById("loading-more-state");
  const trigger = document.getElementById("infinite-scroll-trigger");

  let allAttempts = [];
  let currentOffset = 0;
  let isFetching = false;
  let hasMore = true;
  let activeDateRange = "all";

  /** Escape HTML special chars to prevent XSS. */
  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDuration(sec) {
    const total = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}m ${String(s).padStart(2, "0")}s`;
  }

  function getTitle(attempt) {
    if (attempt.mockName) return attempt.mockName;
    const parts = [];
    if (attempt.subjectName) parts.push(attempt.subjectName);
    if (attempt.subSubjectName) parts.push(attempt.subSubjectName);
    if (attempt.topicName) parts.push(`(${attempt.topicName})`);
    return parts.length ? parts.join(" - ") : "Practice Test";
  }

  function getTestType(attempt) {
    return attempt.mockName ? "mock_pyq" : "topic_practice";
  }

  function getTier(acc) {
    const val = Number(acc) || 0;
    if (val >= 70) return { key: "high", cls: "" };
    if (val >= 50) return { key: "mid", cls: "tier-mid" };
    return { key: "low", cls: "tier-low" };
  }

  function getDaysAgo(startedAt) {
    const d = new Date(startedAt);
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfAttempt = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.max(0, Math.round((startOfToday - startOfAttempt) / 86400000));
  }

  function getGroupLabel(daysAgo) {
    if (daysAgo === 0) return "Today";
    if (daysAgo <= 7) return "Last 7 Days";
    if (daysAgo <= 30) return "Last 30 Days";
    return "Earlier";
  }

  async function fetchAttempts(offset) {
    if (isFetching || !hasMore) return;
    isFetching = true;
    if (offset > 0 && loadingMoreState) {
      loadingMoreState.style.display = "block";
    }

    try {
      const batchLimit = offset === 0 ? 50 : 25;
      const res = await fetch(`/api/user/attempts?offset=${offset}&limit=${batchLimit}`);
      if (!res.ok) throw new Error(`Failed to load attempts: ${res.status}`);

      const data = await res.json();
      const batch = data.attempts || [];
      if (batch.length < batchLimit) hasMore = false;

      allAttempts = allAttempts.concat(batch);
      currentOffset += batch.length;

      updateFilterCounts();
      updateSnapshot();
      renderAttempts();
    } catch (error) {
      console.error(error);
      if (offset === 0) {
        container.innerHTML = `<div class="empty-state">Failed to load attempts. Please try again later.</div>`;
      }
    } finally {
      isFetching = false;
      if (loadingMoreState) loadingMoreState.style.display = "none";
    }
  }

  function updateFilterCounts() {
    const prevSubjChecked = new Set(
      [...document.querySelectorAll(".subj-check:checked")].map((c) => c.value)
    );

    const typeCounts = { mock_pyq: 0, topic_practice: 0 };
    const perfCounts = { high: 0, mid: 0, low: 0 };
    const subjCounts = {};

    allAttempts.forEach((a) => {
      typeCounts[getTestType(a)] += 1;
      perfCounts[getTier(a.accuracy).key] += 1;
      const subj = a.mockName ? "Mock / Full Paper" : (a.subjectName || "Other");
      subjCounts[subj] = (subjCounts[subj] || 0) + 1;
    });

    document.getElementById("cnt-mock_pyq").textContent = typeCounts.mock_pyq;
    document.getElementById("cnt-topic_practice").textContent = typeCounts.topic_practice;
    document.getElementById("cnt-perf-high").textContent = perfCounts.high;
    document.getElementById("cnt-perf-mid").textContent = perfCounts.mid;
    document.getElementById("cnt-perf-low").textContent = perfCounts.low;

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
        const input = label.querySelector("input");
        if (prevSubjChecked.has(subj)) input.checked = true;
        input.addEventListener("change", renderAttempts);
        subjectChecksEl.appendChild(label);
      });
  }

  function updateSnapshot() {
    const period = snapshotPeriod.value;
    const maxDays = period === "day" ? 0 : period === "week" ? 7 : 30;
    const items = allAttempts.filter((a) => getDaysAgo(a.startedAt) <= maxDays);

    document.getElementById("snapAttempted").textContent = items.length;
    if (!items.length) {
      document.getElementById("snapAvgAcc").textContent = "--";
      document.getElementById("snapBestScore").textContent = "--";
      document.getElementById("snapAvgScorePct").textContent = "--";
      return;
    }

    const avgAcc = items.reduce((s, a) => s + (Number(a.accuracy) || 0), 0) / items.length;
    const bestScore = Math.max(...items.map((a) => Number(a.score) || 0));
    const avgScorePct =
      items.reduce((s, a) => {
        const maxMarks = Math.max(1, (Number(a.totalQuestions) || 1) * 2);
        return s + ((Number(a.score) || 0) / maxMarks) * 100;
      }, 0) / items.length;

    document.getElementById("snapAvgAcc").textContent = `${avgAcc.toFixed(1)}%`;
    document.getElementById("snapBestScore").textContent = bestScore;
    document.getElementById("snapAvgScorePct").textContent = `${avgScorePct.toFixed(1)}%`;
  }

  function setDateRange(range) {
    activeDateRange = range;
    document.querySelectorAll(".date-pill").forEach((p) => {
      p.classList.toggle("active", p.dataset.range === range);
    });
  }

  function resetAllFilters() {
    document.querySelectorAll(".type-check, .perf-check, .subj-check").forEach((c) => (c.checked = false));
    setDateRange("all");
    searchInput.value = "";
    sortSelect.value = "recent";
    renderAttempts();
  }

  function renderActiveChips(q, typeChecked, perfChecked, subjChecked) {
    const chips = [];
    const rangeLabels = { today: "Today", "7d": "Last 7 Days", "30d": "Last 30 Days" };
    const typeLabels = { mock_pyq: "Mock / Full Tests", topic_practice: "Topic / Practice" };
    const perfLabels = { high: "Strong (≥ 70%)", mid: "Moderate (50–69%)", low: "Needs Work (< 50%)" };

    if (activeDateRange !== "all") {
      chips.push({ label: rangeLabels[activeDateRange], clear: () => setDateRange("all") });
    }
    if (q) {
      chips.push({ label: `Search: "${q}"`, clear: () => { searchInput.value = ""; } });
    }
    typeChecked.forEach((v) =>
      chips.push({
        label: typeLabels[v] || v,
        clear: () => {
          const el = document.querySelector(`.type-check[value="${v}"]`);
          if (el) el.checked = false;
        },
      })
    );
    perfChecked.forEach((v) =>
      chips.push({
        label: perfLabels[v] || v,
        clear: () => {
          const el = document.querySelector(`.perf-check[value="${v}"]`);
          if (el) el.checked = false;
        },
      })
    );
    subjChecked.forEach((v) =>
      chips.push({
        label: v,
        clear: () => {
          document.querySelectorAll(".subj-check").forEach((el) => {
            if (el.value === v) el.checked = false;
          });
        },
      })
    );

    if (!chips.length) {
      activeChipsBar.style.display = "none";
      activeChipsBar.innerHTML = "";
      return;
    }

    activeChipsBar.style.display = "flex";
    activeChipsBar.innerHTML = "";
    chips.forEach((ch) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "filter-chip";
      btn.innerHTML = `<span>${escapeHtml(ch.label)}</span> <span>×</span>`;
      btn.addEventListener("click", () => {
        ch.clear();
        renderAttempts();
      });
      activeChipsBar.appendChild(btn);
    });

    const clearAll = document.createElement("button");
    clearAll.type = "button";
    clearAll.className = "clear-chips-btn";
    clearAll.textContent = "Clear all";
    clearAll.addEventListener("click", resetAllFilters);
    activeChipsBar.appendChild(clearAll);
  }

  function renderAttempts() {
    if (!allAttempts.length) {
      container.innerHTML = `<div class="empty-state">No attempted tests found.</div>`;
      return;
    }

    const q = searchInput.value.trim().toLowerCase();
    const typeChecked = [...document.querySelectorAll(".type-check:checked")].map((c) => c.value);
    const perfChecked = [...document.querySelectorAll(".perf-check:checked")].map((c) => c.value);
    const subjChecked = [...document.querySelectorAll(".subj-check:checked")].map((c) => c.value);
    const sortMode = sortSelect.value;

    renderActiveChips(q, typeChecked, perfChecked, subjChecked);

    let list = allAttempts.filter((a) => {
      const daysAgo = getDaysAgo(a.startedAt);
      if (activeDateRange === "today" && daysAgo > 0) return false;
      if (activeDateRange === "7d" && daysAgo > 7) return false;
      if (activeDateRange === "30d" && daysAgo > 30) return false;

      const title = getTitle(a).toLowerCase();
      if (q && !title.includes(q)) return false;

      if (typeChecked.length && !typeChecked.includes(getTestType(a))) return false;
      if (perfChecked.length && !perfChecked.includes(getTier(a.accuracy).key)) return false;

      const subj = a.mockName ? "Mock / Full Paper" : (a.subjectName || "Other");
      if (subjChecked.length && !subjChecked.includes(subj)) return false;

      return true;
    });

    if (sortMode === "recent") {
      list.sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
    } else if (sortMode === "oldest") {
      list.sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));
    } else if (sortMode === "low") {
      list.sort((a, b) => (Number(a.accuracy) || 0) - (Number(b.accuracy) || 0));
    } else if (sortMode === "high") {
      list.sort((a, b) => {
        const pctA = (Number(a.score) || 0) / Math.max(1, (Number(a.totalQuestions) || 1) * 2);
        const pctB = (Number(b.score) || 0) / Math.max(1, (Number(b.totalQuestions) || 1) * 2);
        return pctB - pctA;
      });
    }

    if (!list.length) {
      container.innerHTML = `<div class="empty-state">No attempted tests match your current filters.</div>`;
      return;
    }

    const groups = {};
    list.forEach((a) => {
      const g = sortMode === "recent" ? getGroupLabel(getDaysAgo(a.startedAt)) : "Sorted Results";
      (groups[g] = groups[g] || []).push(a);
    });

    container.innerHTML = "";
    Object.entries(groups).forEach(([groupName, items]) => {
      const groupDiv = document.createElement("div");
      const header = document.createElement("div");
      header.className = "group-header";
      header.innerHTML = `
        <span>${escapeHtml(groupName)}</span>
        <span>${items.length} ${items.length === 1 ? "attempt" : "attempts"}</span>
      `;
      groupDiv.appendChild(header);

      const stack = document.createElement("div");
      stack.className = "cards-stack";

      items.forEach((attempt) => {
        const title = getTitle(attempt);
        const tier = getTier(attempt.accuracy);
        const maxMarks = Math.max(1, (Number(attempt.totalQuestions) || 1) * 2);
        const fillPct = Math.min(100, Math.max(0, ((Number(attempt.score) || 0) / maxMarks) * 100)).toFixed(1);
        const dateStr = new Date(attempt.startedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" });
        const isMock = Boolean(attempt.mockName);

        const card = document.createElement("article");
        card.className = `attempt-card ${tier.cls}`.trim();
        card.innerHTML = `
          <div class="card-top">
            <div class="title-block">
              <div class="badges-row">
                <span class="type-pill ${isMock ? "pyq" : "topic"}">${isMock ? "Mock / Full" : "Topic Practice"}</span>
                <span class="date-text">${escapeHtml(dateStr)} • ⏱ ${escapeHtml(formatDuration(attempt.timeTaken))}</span>
              </div>
              <div class="card-title">${escapeHtml(title)}</div>
            </div>
            <div class="score-box">
              <div class="score-num">${escapeHtml(attempt.score)} <span>/ ${escapeHtml(maxMarks)}</span></div>
              <div class="acc-pill">${(Number(attempt.accuracy) || 0).toFixed(1)}% Acc</div>
            </div>
          </div>

          <div class="progress-track">
            <div class="progress-fill" style="width: ${fillPct}%"></div>
          </div>

          <div class="card-bottom">
            <div class="micro-stats">
              <span class="micro-stat"><span class="dot dot-g"></span> ${escapeHtml(attempt.correctCount)} Correct</span>
              <span class="micro-stat"><span class="dot dot-r"></span> ${escapeHtml(attempt.incorrectCount)} Wrong</span>
              <span class="micro-stat"><span class="dot dot-s"></span> ${escapeHtml(attempt.unansweredCount)} Skipped</span>
            </div>
            <div class="actions">
              <button type="button" class="btn sol-btn">Solution</button>
              <button type="button" class="btn ana-btn">Analysis</button>
              <a class="btn btn-primary reattempt-btn" href="/tests/${encodeURIComponent(attempt.testId)}">Reattempt →</a>
            </div>
          </div>
        `;

        card.querySelector(".sol-btn").addEventListener("click", () => {
          window.location.href = `/tests/${attempt.testId}?mode=analysis&attemptId=${attempt.attemptId}`;
        });
        card.querySelector(".ana-btn").addEventListener("click", () => {
          window.location.href = `/analysis/${attempt.attemptId}`;
        });
        card.querySelector(".reattempt-btn").addEventListener("click", (e) => {
          if (!confirm("Are you sure you want to start a new reattempt for this test?")) e.preventDefault();
        });

        stack.appendChild(card);
      });

      groupDiv.appendChild(stack);
      container.appendChild(groupDiv);
    });
  }

  document.querySelectorAll(".date-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      setDateRange(pill.dataset.range);
      renderAttempts();
    });
  });

  searchInput.addEventListener("input", renderAttempts);
  sortSelect.addEventListener("change", renderAttempts);
  snapshotPeriod.addEventListener("change", updateSnapshot);
  document.querySelectorAll(".type-check, .perf-check").forEach((c) => c.addEventListener("change", renderAttempts));
  document.getElementById("resetBtn").addEventListener("click", resetAllFilters);

  if (trigger) {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore && !isFetching) {
          fetchAttempts(currentOffset);
        }
      },
      { rootMargin: "120px" }
    );
    observer.observe(trigger);
  }

  fetchAttempts(0);
});
