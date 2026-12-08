let hierarchyData = null;
let allBookmarks = [];
let filteredBookmarks = [];
let activeSubjectId = null;     // null = All Subjects
let activeSubSubjectId = null;
let activeTopicId = null;
let fcIndex = 0;

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Theme sync
const bmThemeToggle = document.getElementById("bm-theme-toggle");
const bmThemeIcon = document.getElementById("bm-theme-icon");
const bmThemeLabel = document.getElementById("bm-theme-label");

function syncThemeUI() {
  const isDark = document.body.classList.contains("dark");
  if (bmThemeIcon) bmThemeIcon.innerHTML = isDark ? "&#9728;&#65039;" : "&#127769;";
  if (bmThemeLabel) bmThemeLabel.textContent = isDark ? "Light Mode" : "Dark Mode";
}

if (localStorage.getItem("portal_theme") === "dark") {
  document.body.classList.add("dark");
}
syncThemeUI();

if (bmThemeToggle) {
  bmThemeToggle.addEventListener("click", () => {
    document.body.classList.toggle("dark");
    localStorage.setItem("portal_theme", document.body.classList.contains("dark") ? "dark" : "light");
    syncThemeUI();
  });
}

// Lookup helpers
function getSubjectName(id) {
  const s = hierarchyData?.subjects?.find((x) => x.subjectId === id);
  return s ? s.name : "Other";
}
function getSubSubjectName(id) {
  const s = hierarchyData?.subSubjects?.find((x) => x.subSubjectId === id);
  return s ? s.name : "General";
}
function getTopicName(id) {
  const t = hierarchyData?.topics?.find((x) => x.topicId === id);
  return t ? t.name : "General";
}

// Rich question rendering (supports all question_type variants)
function getQuestionBodyHtml(q) {
  const type = q.questionType || "standard";
  let c = q.contentJson;
  if (typeof c === "string") {
    try { c = JSON.parse(c); } catch (_) { c = null; }
  }
  if (!c) return `<p>${escapeHtml(q.question || "")}</p>`;

  let html = "";
  if (Array.isArray(c)) {
    c.forEach((blk) => {
      if (blk.type === "html") html += blk.content || "";
      else html += `<p>${escapeHtml(blk.content || blk.text || "")}</p>`;
    });
    return html;
  }

  if (type === "multi_statement") {
    if (c.preamble) html += `<p>${escapeHtml(c.preamble)}</p>`;
    if (Array.isArray(c.statements)) {
      html += `<ol style="padding-left:20px;margin:6px 0;">`;
      c.statements.forEach((s) => (html += `<li>${escapeHtml(s.text)}</li>`));
      html += `</ol>`;
    }
    const subQ = c.sub_question || c.question;
    if (subQ) html += `<p>${escapeHtml(subQ)}</p>`;
  } else if (type === "match_columns" && c.table_data) {
    if (c.text) html += `<p>${escapeHtml(c.text)}</p>`;
    const colA = c.table_data.column_a || [];
    const colB = c.table_data.column_b || [];
    const rows = Math.max(colA.length, colB.length);
    html += `<table class="q-match-table"><thead><tr><th>Column A</th><th>Column B</th></tr></thead><tbody>`;
    for (let i = 0; i < rows; i++) {
      const tA = colA[i] ? `${escapeHtml(colA[i].id)}. ${escapeHtml(colA[i].text)}` : "";
      const tB = colB[i] ? `${escapeHtml(colB[i].id)}. ${escapeHtml(colB[i].text)}` : "";
      html += `<tr><td>${tA}</td><td>${tB}</td></tr>`;
    }
    html += `</tbody></table>`;
  } else if (type === "assertion_reason") {
    if (c.preamble) html += `<p>${escapeHtml(c.preamble)}</p>`;
    if (c.assertion) html += `<p><strong>Assertion (A):</strong> ${escapeHtml(c.assertion)}</p>`;
    if (c.reason) html += `<p><strong>Reason (R):</strong> ${escapeHtml(c.reason)}</p>`;
  } else if (type === "sequence_arrangement") {
    if (c.preamble) html += `<p>${escapeHtml(c.preamble)}</p>`;
    if (Array.isArray(c.items)) {
      html += `<ol style="padding-left:20px;margin:6px 0;">`;
      c.items.forEach((s) => (html += `<li>${escapeHtml(s.text)}</li>`));
      html += `</ol>`;
    }
    if (c.sub_question) html += `<p>${escapeHtml(c.sub_question)}</p>`;
  } else if (type === "comprehension") {
    if (c.passage) html += `<div class="q-passage-box">${escapeHtml(c.passage)}</div>`;
    if (c.question) html += `<p>${escapeHtml(c.question)}</p>`;
  } else {
    html += `<p>${escapeHtml(c.text || q.question || "")}</p>`;
  }
  return html;
}

function getOptionsList(q) {
  let opts = [];
  let oj = q.optionsJson;
  if (typeof oj === "string") {
    try { oj = JSON.parse(oj); } catch (_) { oj = null; }
  }
  if (Array.isArray(oj) && oj.length) {
    opts = oj.map((o) => ({ id: (o.id || "").toLowerCase(), text: o.text || o.html || "" }));
  } else {
    ["a", "b", "c", "d"].forEach((key) => {
      const val = q[`option${key.toUpperCase()}`];
      if (val) opts.push({ id: key, text: val });
    });
  }
  return opts;
}

function getExplanationHtml(q) {
  let blocks = q.explanationJson;
  if (typeof blocks === "string") {
    try { blocks = JSON.parse(blocks); } catch (_) { blocks = null; }
  }
  if (Array.isArray(blocks) && blocks.length) {
    let html = "";
    blocks.forEach((b) => {
      if (b.type === "html") html += b.content || "";
      else if (b.type === "text") html += `<p style="margin-top:6px;white-space:pre-wrap;">${escapeHtml(b.content)}</p>`;
      else if (b.type === "table") {
        html += `<table class="q-match-table">`;
        if (Array.isArray(b.headers)) {
          html += `<thead><tr>${b.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>`;
        }
        if (Array.isArray(b.rows)) {
          html += `<tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`).join("")}</tbody>`;
        }
        html += `</table>`;
      }
    });
    return html;
  }
  return q.explanation ? `<p style="margin-top:6px;">${escapeHtml(q.explanation)}</p>` : "No explanation available.";
}

// Top Subject Pills with Question Counts
function renderSubjectStrip() {
  const counts = {};
  allBookmarks.forEach((b) => {
    counts[b.subjectId] = (counts[b.subjectId] || 0) + 1;
  });

  const strip = document.getElementById("bm-subj-strip");
  const sortedSubjIds = Object.keys(counts).map(Number).sort((a, b) => counts[b] - counts[a]);

  let html = `
    <button class="bm-subj-pill ${activeSubjectId === null ? "active" : ""}" data-subj="all" type="button">
      <span>All Subjects</span>
      <span class="bm-count-chip">${allBookmarks.length}</span>
    </button>
  `;

  sortedSubjIds.forEach((sid) => {
    html += `
      <button class="bm-subj-pill ${activeSubjectId === sid ? "active" : ""}" data-subj="${sid}" type="button">
        <span>${escapeHtml(getSubjectName(sid))}</span>
        <span class="bm-count-chip">${counts[sid]}</span>
      </button>
    `;
  });

  strip.innerHTML = html;

  strip.querySelectorAll(".bm-subj-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      const val = btn.dataset.subj;
      if (val === "all" || activeSubjectId === Number(val)) {
        activeSubjectId = null;
      } else {
        activeSubjectId = Number(val);
      }
      activeSubSubjectId = null;
      activeTopicId = null;
      renderSubjectStrip();
      renderHierarchyPanel();
      renderBookmarksList();
    });
  });
}

// Right Hierarchy Panel (opens when a subject is clicked)
function renderHierarchyPanel() {
  const panel = document.getElementById("bm-hierarchy-panel");
  const titleEl = document.getElementById("bm-hier-title");
  const treeEl = document.getElementById("bm-hier-tree");

  if (activeSubjectId === null) {
    panel.classList.remove("open");
    return;
  }

  panel.classList.add("open");
  titleEl.textContent = `${getSubjectName(activeSubjectId)} Hierarchy`;

  const tree = {};
  allBookmarks
    .filter((b) => b.subjectId === activeSubjectId)
    .forEach((b) => {
      const ssId = b.subSubjectId;
      const tId = b.topicId;
      if (!tree[ssId]) tree[ssId] = { name: getSubSubjectName(ssId), count: 0, topics: {} };
      tree[ssId].count += 1;
      if (!tree[ssId].topics[tId]) tree[ssId].topics[tId] = { name: getTopicName(tId), count: 0 };
      tree[ssId].topics[tId].count += 1;
    });

  treeEl.innerHTML = Object.entries(tree)
    .map(
      ([ssId, info]) => `
      <div class="bm-hier-group">
        <button class="bm-hier-sub ${activeSubSubjectId === Number(ssId) && activeTopicId === null ? "active" : ""}" data-sub="${ssId}" type="button">
          <span>${escapeHtml(info.name)}</span>
          <span>${info.count}</span>
        </button>
        <div class="bm-hier-topics">
          ${Object.entries(info.topics)
            .map(
              ([tId, tInfo]) => `
            <button class="bm-hier-topic ${activeTopicId === Number(tId) ? "active" : ""}" data-sub="${ssId}" data-topic="${tId}" type="button">
              <span>${escapeHtml(tInfo.name)}</span>
              <span>${tInfo.count}</span>
            </button>
          `
            )
            .join("")}
        </div>
      </div>
    `
    )
    .join("");

  treeEl.querySelectorAll(".bm-hier-sub").forEach((btn) => {
    btn.addEventListener("click", () => {
      const ssId = Number(btn.dataset.sub);
      activeSubSubjectId = activeSubSubjectId === ssId && activeTopicId === null ? null : ssId;
      activeTopicId = null;
      renderHierarchyPanel();
      renderBookmarksList();
    });
  });

  treeEl.querySelectorAll(".bm-hier-topic").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tId = Number(btn.dataset.topic);
      activeSubSubjectId = Number(btn.dataset.sub);
      activeTopicId = activeTopicId === tId ? null : tId;
      renderHierarchyPanel();
      renderBookmarksList();
    });
  });
}

function getFilteredBookmarks() {
  const statusFilter = document.getElementById("bm-status-filter").value;
  const search = document.getElementById("bm-search").value.trim().toLowerCase();

  return allBookmarks.filter((b) => {
    if (activeSubjectId !== null && b.subjectId !== activeSubjectId) return false;
    if (activeSubSubjectId !== null && b.subSubjectId !== activeSubSubjectId) return false;
    if (activeTopicId !== null && b.topicId !== activeTopicId) return false;
    const mStatus = b.masteryStatus || "review";
    if (statusFilter !== "All" && mStatus !== statusFilter) return false;
    if (search) {
      const hay = `${b.question || ""} ${getTopicName(b.topicId)} ${getSubjectName(b.subjectId)} ${b.note || ""}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

async function patchBookmarkMeta(questionId, payload) {
  await fetch(`/api/bookmarks/${encodeURIComponent(questionId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

function renderBookmarksList() {
  filteredBookmarks = getFilteredBookmarks();
  document.getElementById("bm-stat-showing").textContent = filteredBookmarks.length;

  const container = document.getElementById("bookmarks-container");
  if (!filteredBookmarks.length) {
    container.innerHTML = `<div class="bm-card bm-empty">No bookmarked questions found for this filter.</div>`;
    return;
  }

  container.innerHTML = filteredBookmarks
    .map((q) => {
      const subjName = getSubjectName(q.subjectId);
      const topicName = getTopicName(q.topicId);
      const mStatus = q.masteryStatus || "review";
      const opts = getOptionsList(q);
      const sourceHref = q.latestAttemptId
        ? `/analysis/${q.latestAttemptId}`
        : q.testId
        ? `/tests/${q.testId}`
        : null;

      return `
        <div class="bm-q-card" data-qid="${escapeHtml(q.questionId)}" data-correct="${escapeHtml((q.correctAnswer || "").toLowerCase())}">
          <div class="bm-q-top">
            <div class="bm-q-tags">
              <span class="bm-tag subj">${escapeHtml(subjName)} &bull; ${escapeHtml(topicName)}</span>
              ${q.askedIn ? `<span class="bm-tag">${escapeHtml(q.askedIn)}</span>` : ""}
              <span class="bm-status-badge ${mStatus}" title="Click to toggle Mastery">
                ${mStatus === "mastered" ? "&#10003; Mastered" : "Needs Review"}
              </span>
            </div>
            <button class="bm-remove-btn" type="button" title="Remove bookmark">&times;</button>
          </div>

          <div class="bm-q-text">${getQuestionBodyHtml(q)}</div>

          ${q.note ? `<div class="bm-note-saved">&#128221; ${escapeHtml(q.note)}</div>` : ""}
          <div class="bm-note-box">
            <input class="bm-note-input" type="text" value="${escapeHtml(q.note || "")}" placeholder="Write a quick memory trick or formula..." />
            <button class="btn-primary bm-note-save" style="padding:4px 12px;font-size:11px;" type="button">Save Note</button>
          </div>

          <div class="bm-opts-grid">
            ${opts.map((o) => `<button class="bm-opt" type="button" data-opt="${escapeHtml(o.id)}"><strong>${escapeHtml(o.id)})</strong> ${escapeHtml(o.text)}</button>`).join("")}
          </div>

          <div class="bm-sol-box">
            <strong>Answer: ${escapeHtml((q.correctAnswer || "").toUpperCase())}</strong>
            <div>${getExplanationHtml(q)}</div>
          </div>

          <div class="bm-q-footer">
            <div style="display:flex;gap:10px;">
              <button class="bm-link-btn bm-sol-toggle" type="button">Show Solution</button>
              <button class="bm-link-btn bm-note-toggle" type="button">${q.note ? "Edit Note" : "+ Add Note"}</button>
            </div>
            ${sourceHref ? `<a href="${sourceHref}" class="bm-source-link">View Source Test &rarr;</a>` : ""}
          </div>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll(".bm-q-card").forEach((card) => {
    const qid = card.dataset.qid;
    const item = allBookmarks.find((x) => x.questionId === qid);
    const correct = card.dataset.correct;
    const solBox = card.querySelector(".bm-sol-box");
    const solBtn = card.querySelector(".bm-sol-toggle");
    const noteBox = card.querySelector(".bm-note-box");

    card.querySelector(".bm-status-badge").addEventListener("click", async () => {
      const next = (item.masteryStatus || "review") === "mastered" ? "review" : "mastered";
      item.masteryStatus = next;
      renderBookmarksList();
      await patchBookmarkMeta(qid, { masteryStatus: next });
    });

    card.querySelector(".bm-note-toggle").addEventListener("click", () => {
      noteBox.classList.toggle("open");
    });

    card.querySelector(".bm-note-save").addEventListener("click", async () => {
      const val = card.querySelector(".bm-note-input").value.trim();
      item.note = val;
      renderBookmarksList();
      await patchBookmarkMeta(qid, { note: val });
    });

    card.querySelector(".bm-remove-btn").addEventListener("click", async () => {
      const res = await fetch("/api/bookmarks/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: qid, testId: item.testId || null }),
      });
      if (res.ok) {
        allBookmarks = allBookmarks.filter((x) => x.questionId !== qid);
        renderSubjectStrip();
        renderHierarchyPanel();
        renderBookmarksList();
      }
    });

    card.querySelectorAll(".bm-opt").forEach((optBtn) => {
      optBtn.addEventListener("click", () => {
        card.querySelectorAll(".bm-opt").forEach((o) => o.classList.remove("correct", "wrong"));
        const chosen = optBtn.dataset.opt;
        if (chosen === correct) {
          optBtn.classList.add("correct");
        } else {
          optBtn.classList.add("wrong");
          const rightBtn = card.querySelector(`.bm-opt[data-opt="${correct}"]`);
          if (rightBtn) rightBtn.classList.add("correct");
        }
        solBox.classList.add("open");
        solBtn.textContent = "Hide Solution";
      });
    });

    solBtn.addEventListener("click", () => {
      const isOpen = solBox.classList.toggle("open");
      solBtn.textContent = isOpen ? "Hide Solution" : "Show Solution";
    });
  });

  if (typeof renderMath === "function") {
    renderMath(container);
  }
}

// Flashcard Modal
function renderFlashcard() {
  if (!filteredBookmarks.length) return;
  const q = filteredBookmarks[fcIndex];
  document.getElementById("fc-counter").textContent = `Card ${fcIndex + 1} of ${filteredBookmarks.length}`;
  document.getElementById("fc-tags").innerHTML = `
    <span class="bm-tag subj">${escapeHtml(getSubjectName(q.subjectId))} &bull; ${escapeHtml(getTopicName(q.topicId))}</span>
    ${q.askedIn ? `<span class="bm-tag">${escapeHtml(q.askedIn)}</span>` : ""}
  `;
  const qEl = document.getElementById("fc-question");
  qEl.innerHTML = getQuestionBodyHtml(q);

  const opts = getOptionsList(q);
  const rightOpt = opts.find((o) => o.id === (q.correctAnswer || "").toLowerCase());
  const ansEl = document.getElementById("fc-answer");
  ansEl.innerHTML = `
    <strong>Answer: ${escapeHtml((q.correctAnswer || "").toUpperCase())}${rightOpt ? ") " + escapeHtml(rightOpt.text) : ""}</strong>
    <div>${getExplanationHtml(q)}</div>
    ${q.note ? `<div style="margin-top:8px;color:#ffc01e;font-style:italic;">Note: ${escapeHtml(q.note)}</div>` : ""}
  `;
  ansEl.classList.remove("open");
  document.getElementById("fc-flip").textContent = "Show Answer";
  document.getElementById("fc-master").textContent =
    (q.masteryStatus || "review") === "mastered" ? "Mastered \u2713" : "Mark Mastered";

  if (typeof renderMath === "function") {
    renderMath(qEl);
    renderMath(ansEl);
  }
}

document.getElementById("bm-flashcard-btn").addEventListener("click", () => {
  if (!filteredBookmarks.length) {
    alert("No bookmarked questions in the current filter.");
    return;
  }
  fcIndex = 0;
  renderFlashcard();
  document.getElementById("fc-backdrop").classList.add("open");
});

document.getElementById("fc-close").addEventListener("click", () => {
  document.getElementById("fc-backdrop").classList.remove("open");
});

document.getElementById("fc-flip").addEventListener("click", () => {
  const isOpen = document.getElementById("fc-answer").classList.toggle("open");
  document.getElementById("fc-flip").textContent = isOpen ? "Hide Answer" : "Show Answer";
});

document.getElementById("fc-prev").addEventListener("click", () => {
  fcIndex = (fcIndex - 1 + filteredBookmarks.length) % filteredBookmarks.length;
  renderFlashcard();
});

document.getElementById("fc-next").addEventListener("click", () => {
  fcIndex = (fcIndex + 1) % filteredBookmarks.length;
  renderFlashcard();
});

document.getElementById("fc-master").addEventListener("click", async () => {
  const q = filteredBookmarks[fcIndex];
  const next = (q.masteryStatus || "review") === "mastered" ? "review" : "mastered";
  q.masteryStatus = next;
  renderFlashcard();
  renderBookmarksList();
  await patchBookmarkMeta(q.questionId, { masteryStatus: next });
});

document.getElementById("bm-shuffle-btn").addEventListener("click", () => {
  allBookmarks.sort(() => Math.random() - 0.5);
  renderBookmarksList();
});

document.getElementById("bm-hier-close").addEventListener("click", () => {
  activeSubjectId = null;
  activeSubSubjectId = null;
  activeTopicId = null;
  renderSubjectStrip();
  renderHierarchyPanel();
  renderBookmarksList();
});

document.getElementById("bm-status-filter").addEventListener("change", renderBookmarksList);
document.getElementById("bm-search").addEventListener("input", renderBookmarksList);

async function init() {
  try {
    const [hierRes, bmRes] = await Promise.all([
      fetch("/api/hierarchy"),
      fetch("/api/user/bookmarked-questions"),
    ]);
    if (!hierRes.ok || !bmRes.ok) throw new Error("Failed to load bookmarks");
    hierarchyData = await hierRes.json();
    allBookmarks = await bmRes.json();

    renderSubjectStrip();
    renderHierarchyPanel();
    renderBookmarksList();
  } catch (err) {
    console.error(err);
    document.getElementById("bookmarks-container").innerHTML =
      `<div class="bm-card bm-empty">Failed to load bookmarks. Please refresh.</div>`;
  }
}

init();
