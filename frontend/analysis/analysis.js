const MARKS_CORRECT = 2;
const MARKS_INCORRECT = -0.5;
const CUTOFF_PERCENT = 0.7;

// Sync portal_theme
if (localStorage.getItem("portal_theme") === "dark") {
  document.documentElement.classList.add("dark");
}

function getAttemptIdFromUrl() {
  const parts = window.location.pathname.split("/").filter(Boolean);
  return parts.length >= 2 ? parts[1] : null;
}

function fmtHMS(secs) {
  const total = Math.max(0, Math.round(Number(secs) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const loadingEl = document.getElementById("loading-state");
const errorEl = document.getElementById("error-state");
const contentEl = document.getElementById("content-wrap");
const dropdownWrap = document.getElementById("attempt-dropdown-wrap");
const selectEl = document.getElementById("attempt-select");

async function safeJson(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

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

    const [testData, historyData, hierarchyData] = await Promise.all([
      safeJson(`/api/tests/${encodeURIComponent(data.testId)}`),
      safeJson(`/api/tests/${encodeURIComponent(data.testId)}/attempts`),
      safeJson("/api/hierarchy"),
    ]);

    renderPage(data, testData, historyData, hierarchyData);
  } catch (err) {
    console.error("Failed to load attempt:", err);
    showError();
  }
}

function showError() {
  loadingEl.style.display = "none";
  errorEl.style.display = "flex";
}

function buildQuestionMetaMap(testData, hierarchyData) {
  const subjectMap = {};
  const topicMap = {};
  (hierarchyData?.subjects || []).forEach((s) => (subjectMap[s.subjectId] = s.name));
  (hierarchyData?.topics || []).forEach((t) => (topicMap[t.topicId] = t.name));

  const qMap = {};
  (testData?.questions || []).forEach((q, idx) => {
    qMap[q.questionId] = {
      qNum: idx + 1,
      section: q.sectionName || subjectMap[q.subjectId] || "General",
      topic: topicMap[q.topicId] || q.sectionName || subjectMap[q.subjectId] || "General",
    };
  });
  return { qMap, testName: testData?.testName || "" };
}

function renderPage(data, testData, historyData, hierarchyData) {
  loadingEl.style.display = "none";
  contentEl.style.display = "flex";

  const {
    attemptId,
    testId,
    startedAt,
    timeTaken,
    score,
    correctCount,
    incorrectCount,
    unansweredCount,
    totalQuestions,
    accuracy,
    completionRate,
    answers,
    sectionName,
  } = data;

  const { qMap, testName } = buildQuestionMetaMap(testData, hierarchyData);

  if (testName) {
    document.getElementById("crumb-sep").style.display = "inline";
    const tnEl = document.getElementById("crumb-test-name");
    tnEl.textContent = testName;
    tnEl.style.display = "inline";
  }

  // History & Attempt Deltas
  const attempts = historyData?.attempts || [];
  let attemptNoLabel = "";
  if (attempts.length > 0) {
    const currIdx = attempts.findIndex((a) => a.attemptId === attemptId);
    const curr = currIdx >= 0 ? attempts[currIdx] : null;
    if (curr) attemptNoLabel = `Attempt #${curr.attemptNo} • `;

    if (attempts.length > 1) {
      buildDropdown(attempts, attemptId);
      const prev = currIdx >= 0 && currIdx + 1 < attempts.length ? attempts[currIdx + 1] : null;
      const bestScore = Math.max(...attempts.map((a) => Number(a.score) || 0));

      const chipsEl = document.getElementById("compare-chips");
      chipsEl.style.display = "flex";
      const chipHtml = [];
      if (prev) {
        chipHtml.push(`<span class="compare-chip">Prev (#${prev.attemptNo}): ${prev.score}</span>`);
        const scoreDiff = Number(score) - Number(prev.score);
        const accDiff = Number(accuracy) - Number(prev.accuracy);
        const sEl = document.getElementById("m-score-delta");
        sEl.textContent = `${scoreDiff >= 0 ? "+" : ""}${scoreDiff.toFixed(1)} vs prev`;
        sEl.className = `delta-pill ${scoreDiff < 0 ? "neg" : ""}`;
        sEl.style.display = "inline-block";

        const aEl = document.getElementById("m-acc-delta");
        aEl.textContent = `${accDiff >= 0 ? "+" : ""}${accDiff.toFixed(1)}%`;
        aEl.className = `delta-pill ${accDiff < 0 ? "neg" : ""}`;
        aEl.style.display = "inline-block";
      }
      chipHtml.push(
        `<span class="compare-chip">Best: ${bestScore}${Number(score) >= bestScore ? " (New PB!)" : ""}</span>`
      );
      chipsEl.innerHTML = chipHtml.join("");
    }
  }

  document.getElementById("page-sub").textContent = `${attemptNoLabel}Submitted on ${fmtDate(startedAt)} • Total Time: ${fmtHMS(timeTaken)}`;

  const maxScore = totalQuestions * MARKS_CORRECT;
  const avgTimeSecs = totalQuestions > 0 ? Math.round(timeTaken / totalQuestions) : 0;

  document.getElementById("m-score").textContent = `${score}`;
  document.getElementById("m-score-sub").textContent = `out of ${maxScore} marks`;
  document.getElementById("m-accuracy").textContent = `${accuracy}%`;
  document.getElementById("m-accuracy-sub").textContent = `${correctCount} correct of ${correctCount + incorrectCount} attempted`;
  document.getElementById("m-completion").textContent = `${completionRate}%`;
  document.getElementById("m-completion-sub").textContent = `${correctCount + incorrectCount} of ${totalQuestions} answered • ${unansweredCount} skipped`;
  document.getElementById("m-time").textContent = fmtHMS(avgTimeSecs);
  document.getElementById("m-time-sub").textContent = `total time: ${fmtHMS(timeTaken)}`;

  // Cutoff Banner
  const cutoffScore = maxScore * CUTOFF_PERCENT;
  const banner = document.getElementById("insight-banner");
  const insightIcon = document.getElementById("insight-icon");
  const insightHead = document.getElementById("insight-heading");
  const insightText = document.getElementById("insight-text");

  if (score >= cutoffScore) {
    banner.classList.add("passed");
    insightIcon.textContent = "✅";
    insightHead.textContent = `You cleared the cutoff by +${(score - cutoffScore).toFixed(1)} marks!`;
    insightText.textContent = `Target cutoff: ${cutoffScore.toFixed(1)} / ${maxScore} (${Math.round(CUTOFF_PERCENT * 100)}%). Review your ${incorrectCount} incorrect and ${unansweredCount} skipped questions below.`;
  } else {
    banner.classList.remove("passed");
    insightIcon.textContent = "⚠️";
    insightHead.textContent = `You missed the cutoff by ${(cutoffScore - score).toFixed(1)} marks.`;
    insightText.textContent = `Target cutoff: ${cutoffScore.toFixed(1)} / ${maxScore} (${Math.round(CUTOFF_PERCENT * 100)}%). Use the Solutions view to go through incorrect and skipped questions.`;
  }

  // Donut & Breakdown
  renderDonut(correctCount, incorrectCount, unansweredCount, totalQuestions);
  const reviewList = answers.filter((a) => a.wasMarkedReview || a.isWatchOut);
  const reviewRight = reviewList.filter((a) => a.isCorrect).length;
  document.getElementById("legend-correct").textContent = `${correctCount}`;
  document.getElementById("legend-incorrect").textContent = `${incorrectCount}`;
  document.getElementById("legend-skipped").textContent = `${unansweredCount}`;
  document.getElementById("legend-review").textContent = `${reviewList.length} (${reviewRight} right)`;

  // Score Details
  const correctPts = correctCount * MARKS_CORRECT;
  const incorrectPts = incorrectCount * MARKS_INCORRECT;
  document.getElementById("sd-correct").textContent = `${correctCount} × +${MARKS_CORRECT}`;
  document.getElementById("sd-correct-pts").textContent = `+${correctPts.toFixed(1)}`;
  document.getElementById("sd-incorrect").textContent = `${incorrectCount} × -${Math.abs(MARKS_INCORRECT)}`;
  document.getElementById("sd-incorrect-pts").textContent = `-${Math.abs(incorrectPts).toFixed(1)}`;
  document.getElementById("sd-skipped").textContent = `${unansweredCount} × 0`;
  document.getElementById("sd-total").textContent = `${score} / ${maxScore}`;
  document.querySelector(".total-row .score-row-points").classList.add(score >= 0 ? "positive" : "negative");

  const fillPct = Math.min(100, Math.max(0, (score / Math.max(1, maxScore)) * 100));
  document.getElementById("cutoff-bar-fill").style.width = `${fillPct}%`;
  document.getElementById("cutoff-bar-marker").style.left = `${CUTOFF_PERCENT * 100}%`;
  document.getElementById("cutoff-bar-target").textContent = `Cutoff (${Math.round(CUTOFF_PERCENT * 100)}% = ${cutoffScore.toFixed(0)})`;
  document.getElementById("cutoff-bar-max").textContent = `Max (${maxScore})`;

  // Enrich answers and sort strictly by question number Q1..QN
  const enriched = answers
    .map((a, idx) => {
      const meta = qMap[a.questionId] || { qNum: idx + 1, section: sectionName || "General", topic: "General" };
      const isAnswered = a.selectedAnswer !== null && a.selectedAnswer !== undefined && a.selectedAnswer !== "";
      let outcome = "skipped";
      if (isAnswered) outcome = a.isCorrect ? "correct" : "wrong";
      const sec = Number(a.timeSpentSeconds) || 0;
      let mapStatus = "skipped";
      if (outcome === "wrong") mapStatus = "wrong";
      else if (outcome === "correct") mapStatus = sec > 45 ? "slow-correct" : "fast-correct";
      return {
        ...a,
        qNum: meta.qNum,
        section: meta.section,
        topic: meta.topic,
        outcome,
        mapStatus,
        sec,
        flagged: Boolean(a.wasMarkedReview || a.isWatchOut),
      };
    })
    .sort((a, b) => a.qNum - b.qNum);

  const sectionsOrder = [];
  enriched.forEach((q) => {
    if (!sectionsOrder.includes(q.section)) sectionsOrder.push(q.section);
  });

  const baseSolUrl = `/tests/${encodeURIComponent(testId)}?attemptId=${encodeURIComponent(attemptId)}&mode=analysis${sectionName ? `&section=${encodeURIComponent(sectionName)}` : ""}`;

  // Populate section dropdowns
  ["tm-section-select", "pace-section-select", "qmap-section-select"].forEach((id) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    sel.innerHTML = `<option value="all">All Sections</option>`;
    sectionsOrder.forEach((sec, idx) => {
      const opt = document.createElement("option");
      opt.value = sec;
      opt.textContent = `Sec ${idx + 1}: ${sec}`;
      sel.appendChild(opt);
    });
  });

  // Section-wise Scorecard
  renderSectionScorecard(enriched);

  // Time Management & Slowest Questions
  renderTimeManagement(enriched, baseSolUrl);

  // Pacing & Topics
  renderPacing(enriched, baseSolUrl);
  renderTopics(enriched);

  // Interactive Question Map
  renderQuestionMap(enriched, sectionsOrder, baseSolUrl);

  // Top Buttons
  document.getElementById("btn-solutions").addEventListener("click", () => {
    window.location.href = baseSolUrl;
  });

  document.getElementById("btn-reattempt").addEventListener("click", () => {
    if (!confirm("Are you sure you want to start a new reattempt for this test?")) return;
    let url = `/tests/${testId}`;
    if (sectionName) url += `?section=${encodeURIComponent(sectionName)}`;
    window.location.href = url;
  });
}

function renderSectionScorecard(enriched) {
  const bySec = {};
  enriched.forEach((q) => {
    const s = q.section || "General";
    if (!bySec[s]) bySec[s] = { total: 0, correct: 0, wrong: 0, skipped: 0, time: 0 };
    bySec[s].total += 1;
    bySec[s].time += q.sec;
    if (q.outcome === "correct") bySec[s].correct += 1;
    else if (q.outcome === "wrong") bySec[s].wrong += 1;
    else bySec[s].skipped += 1;
  });

  const entries = Object.entries(bySec);
  if (!entries.length) return;

  document.getElementById("section-scorecard-card").style.display = "block";
  document.getElementById("section-scorecard-sub").textContent = `${entries.length} Section${entries.length > 1 ? "s" : ""} • ${enriched.length} Questions`;

  document.getElementById("section-scorecard-body").innerHTML = entries
    .map(([secName, st]) => {
      const attempted = st.correct + st.wrong;
      const acc = attempted > 0 ? Math.round((st.correct / attempted) * 100) : 0;
      const secScore = st.correct * MARKS_CORRECT + st.wrong * MARKS_INCORRECT;
      const maxSec = st.total * MARKS_CORRECT;
      const avgSec = st.total > 0 ? Math.round(st.time / st.total) : 0;
      return `
        <tr>
          <td><strong>${escapeHtml(secName)}</strong></td>
          <td class="mono">${attempted} / ${st.total}</td>
          <td class="mono" style="color: var(--accent-dark);">${st.correct}</td>
          <td class="mono" style="color: var(--rose);">${st.wrong}</td>
          <td class="mono" style="color: var(--ink-3);">${st.skipped}</td>
          <td class="mono">${secScore.toFixed(1)} / ${maxSec}</td>
          <td>
            <div class="acc-bar-wrap">
              <div class="acc-track"><div class="acc-fill" style="width: ${acc}%;"></div></div>
              <span class="mono">${acc}%</span>
            </div>
          </td>
          <td class="mono">${fmtHMS(st.time)}</td>
          <td class="mono">${avgSec}s</td>
        </tr>
      `;
    })
    .join("");
}

function renderTimeManagement(enriched, baseSolUrl) {
  const sel = document.getElementById("tm-section-select");

  function draw() {
    const secVal = sel ? sel.value : "all";
    const items = secVal === "all" ? enriched : enriched.filter((q) => q.section === secVal);

    const sumOutcome = (out) => {
      const arr = items.filter((q) => q.outcome === out);
      const totalSec = arr.reduce((s, q) => s + q.sec, 0);
      const avg = arr.length ? Math.round(totalSec / arr.length) : 0;
      return { count: arr.length, totalSec, avg };
    };

    const c = sumOutcome("correct");
    const w = sumOutcome("wrong");
    const sk = sumOutcome("skipped");

    document.getElementById("tm-correct-lbl").textContent = `On Correct (${c.count})`;
    document.getElementById("tm-correct-val").textContent = fmtHMS(c.totalSec);
    document.getElementById("tm-correct-sub").textContent = `Avg ${c.avg}s / Q`;

    document.getElementById("tm-wrong-lbl").textContent = `On Wrong (${w.count})`;
    document.getElementById("tm-wrong-val").textContent = fmtHMS(w.totalSec);
    document.getElementById("tm-wrong-sub").textContent = `Avg ${w.avg}s / Q`;

    document.getElementById("tm-skip-lbl").textContent = `On Skipped (${sk.count})`;
    document.getElementById("tm-skip-val").textContent = fmtHMS(sk.totalSec);
    document.getElementById("tm-skip-sub").textContent = `Avg ${sk.avg}s / Q`;

    const slowest = [...items].sort((a, b) => b.sec - a.sec).slice(0, 3);
    document.getElementById("slow-list").innerHTML = slowest
      .map((q) => {
        const badgeCls = q.outcome === "correct" ? "badge-a" : "badge-r";
        const label = q.outcome === "correct" ? "Slow Correct" : q.outcome === "wrong" ? "Wrong" : "Skipped";
        return `
          <div class="slow-item">
            <span><strong>Q${q.qNum}</strong> • ${escapeHtml(q.section)}</span>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="badge ${badgeCls}">${label} • ${fmtHMS(q.sec)}</span>
              <a class="btn" style="padding: 4px 9px; font-size: 11.5px;" href="${baseSolUrl}&q=${q.qNum}">Solution →</a>
            </div>
          </div>
        `;
      })
      .join("");
  }

  if (sel) sel.addEventListener("change", draw);
  draw();
}

function renderPacing(enriched, baseSolUrl) {
  const sel = document.getElementById("pace-section-select");
  const container = document.getElementById("pacing-bars");
  const tip = document.getElementById("pace-tooltip");

  function draw() {
    const secVal = sel ? sel.value : "all";
    const items = secVal === "all" ? enriched.slice(0, 60) : enriched.filter((q) => q.section === secVal);
    const maxSec = Math.max(20, ...items.map((q) => q.sec));

    container.innerHTML = "";
    items.forEach((q) => {
      const h = Math.min(100, Math.max(8, Math.round((q.sec / maxSec) * 100)));
      const cls = q.outcome === "wrong" ? "wrong" : q.outcome === "skipped" ? "skipped" : "";
      const bar = document.createElement("a");
      bar.className = `pace-bar ${cls}`.trim();
      bar.style.height = `${h}%`;
      bar.href = `${baseSolUrl}&q=${q.qNum}`;

      bar.addEventListener("mouseenter", (e) => {
        if (!tip) return;
        tip.textContent = `Q${q.qNum} • ${q.section} • ${fmtHMS(q.sec)} (${q.outcome})`;
        tip.style.display = "block";
        tip.style.left = `${e.clientX + 12}px`;
        tip.style.top = `${e.clientY - 34}px`;
      });
      bar.addEventListener("mousemove", (e) => {
        if (!tip) return;
        tip.style.left = `${e.clientX + 12}px`;
        tip.style.top = `${e.clientY - 34}px`;
      });
      bar.addEventListener("mouseleave", () => {
        if (tip) tip.style.display = "none";
      });

      container.appendChild(bar);
    });
  }

  if (sel) sel.addEventListener("change", draw);
  draw();
}

function renderTopics(enriched) {
  const byTopic = {};
  enriched.forEach((q) => {
    if (q.outcome === "skipped") return;
    const key = q.topic || q.section || "General";
    if (!byTopic[key]) byTopic[key] = { name: key, correct: 0, total: 0 };
    byTopic[key].total += 1;
    if (q.outcome === "correct") byTopic[key].correct += 1;
  });

  const list = Object.values(byTopic)
    .map((t) => ({ ...t, acc: Math.round((t.correct / t.total) * 100) }))
    .sort((a, b) => b.acc - a.acc);

  const el = document.getElementById("topic-list");
  if (!list.length) {
    el.innerHTML = `<div style="font-size: 12.5px; color: var(--ink-3);">Attempt more questions to see topic strengths.</div>`;
    return;
  }

  const topTwo = list.slice(0, 2);
  const weakTwo = list.filter((t) => t.acc < 70).slice(-2).reverse();
  const combined = [...topTwo, ...weakTwo.filter((w) => !topTwo.some((t) => t.name === w.name))];

  el.innerHTML = combined
    .map((t) => {
      const isWeak = t.acc < 70;
      return `
        <div class="topic-item">
          <span><strong>${escapeHtml(t.name)}</strong></span>
          <div style="display: flex; align-items: center; gap: 8px;">
            <span class="badge ${isWeak ? "badge-r" : "badge-g"}">${t.acc}% (${t.correct}/${t.total})</span>
            ${isWeak ? `<a class="btn btn-emerald" style="padding: 4px 9px; font-size: 11.5px;" href="/revision">Revise</a>` : ""}
          </div>
        </div>
      `;
    })
    .join("");
}

function renderQuestionMap(enriched, sectionsOrder, baseSolUrl) {
  const counts = {
    all: enriched.length,
    "fast-correct": enriched.filter((q) => q.mapStatus === "fast-correct").length,
    "slow-correct": enriched.filter((q) => q.mapStatus === "slow-correct").length,
    wrong: enriched.filter((q) => q.mapStatus === "wrong").length,
    skipped: enriched.filter((q) => q.mapStatus === "skipped").length,
  };

  document.getElementById("qmap-heading").textContent = `Interactive Question Map (Q1 – Q${enriched.length})`;

  const filtersEl = document.getElementById("qmap-filters");
  const secSel = document.getElementById("qmap-section-select");
  const containerEl = document.getElementById("qmap-container");

  const filterDefs = [
    { key: "all", label: `All (${counts.all})` },
    { key: "fast-correct", label: `Fast & Correct (${counts["fast-correct"]})` },
    { key: "slow-correct", label: `Slow & Correct (${counts["slow-correct"]})` },
    { key: "wrong", label: `Incorrect (${counts.wrong})` },
    { key: "skipped", label: `Skipped (${counts.skipped})` },
  ];

  let activeFilter = "all";

  function drawGrid() {
    const secVal = secSel ? secSel.value : "all";
    const targetSections = secVal === "all" ? sectionsOrder : [secVal];
    const isSingle = targetSections.length === 1;

    containerEl.innerHTML = `<div class="qmap-sections-row">${targetSections
      .map((secName) => {
        const secNum = sectionsOrder.indexOf(secName) + 1;
        const secItems = enriched.filter((q) => q.section === secName);
        const items = activeFilter === "all" ? secItems : secItems.filter((q) => q.mapStatus === activeFilter);
        if (!items.length) return "";
        const firstQ = secItems[0]?.qNum;
        const lastQ = secItems[secItems.length - 1]?.qNum;
        const shortName = secName.length > 22 && !isSingle ? `${secName.slice(0, 20)}…` : secName;

        return `
          <div class="qmap-sec-block ${isSingle ? "single" : ""}">
            <div class="qmap-sec-title" title="${escapeHtml(secName)}">
              <span>Sec ${secNum}: ${escapeHtml(shortName)}</span>
              <span style="font-family: 'JetBrains Mono', monospace; color: var(--ink-3); font-size: 11px;">Q${firstQ}–${lastQ}</span>
            </div>
            <div class="qmap-grid">
              ${items
                .map(
                  (q) => `
                <a class="qcell ${q.mapStatus}" href="${baseSolUrl}&q=${q.qNum}" title="Q${q.qNum} • ${q.sec}s • Click to view Solution">
                  ${q.qNum}
                  ${q.flagged ? '<span class="review-dot"></span>' : ""}
                </a>
              `
                )
                .join("")}
            </div>
          </div>
        `;
      })
      .join("")}</div>`;
  }

  filtersEl.innerHTML = filterDefs
    .map((f) => `<button type="button" class="qmap-pill ${f.key === activeFilter ? "active" : ""}" data-filter="${f.key}">${f.label}</button>`)
    .join("");

  filtersEl.querySelectorAll(".qmap-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      filtersEl.querySelectorAll(".qmap-pill").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeFilter = btn.dataset.filter;
      drawGrid();
    });
  });

  if (secSel) secSel.addEventListener("change", drawGrid);
  drawGrid();
}

function renderDonut(correct, incorrect, skipped, total) {
  const svg = document.getElementById("donut-svg");
  svg.innerHTML = "";
  const cx = 75;
  const cy = 75;
  const r = 56;
  const circum = 2 * Math.PI * r;

  const track = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  track.setAttribute("cx", cx);
  track.setAttribute("cy", cy);
  track.setAttribute("r", r);
  track.setAttribute("fill", "none");
  track.setAttribute("stroke", "var(--surface-soft)");
  track.setAttribute("stroke-width", "14");
  svg.appendChild(track);

  let offset = 0;
  if (total > 0) {
    [
      { count: correct, color: "#10b981" },
      { count: incorrect, color: "#ef4444" },
    ].forEach(({ count, color }) => {
      if (count <= 0) return;
      const dash = (count / total) * circum;
      const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      circle.setAttribute("cx", cx);
      circle.setAttribute("cy", cy);
      circle.setAttribute("r", r);
      circle.setAttribute("fill", "none");
      circle.setAttribute("stroke", color);
      circle.setAttribute("stroke-width", "14");
      circle.setAttribute("stroke-dasharray", `${dash} ${circum - dash}`);
      circle.setAttribute("stroke-dashoffset", -offset);
      circle.setAttribute("transform", `rotate(-90 ${cx} ${cy})`);
      svg.appendChild(circle);
      offset += dash;
    });
  }

  const numTxt = document.createElementNS("http://www.w3.org/2000/svg", "text");
  numTxt.setAttribute("x", cx);
  numTxt.setAttribute("y", cy - 3);
  numTxt.setAttribute("text-anchor", "middle");
  numTxt.setAttribute("fill", "var(--ink)");
  numTxt.setAttribute("font-size", "24");
  numTxt.setAttribute("font-weight", "800");
  numTxt.setAttribute("font-family", "JetBrains Mono, monospace");
  numTxt.textContent = total;
  svg.appendChild(numTxt);

  const lblTxt = document.createElementNS("http://www.w3.org/2000/svg", "text");
  lblTxt.setAttribute("x", cx);
  lblTxt.setAttribute("y", cy + 15);
  lblTxt.setAttribute("text-anchor", "middle");
  lblTxt.setAttribute("fill", "var(--ink-3)");
  lblTxt.setAttribute("font-size", "11");
  lblTxt.setAttribute("font-weight", "600");
  lblTxt.textContent = "Total";
  svg.appendChild(lblTxt);
}

function buildDropdown(attempts, currentAttemptId) {
  selectEl.innerHTML = "";
  attempts.forEach((a) => {
    const opt = document.createElement("option");
    opt.value = a.attemptId;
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

init();
