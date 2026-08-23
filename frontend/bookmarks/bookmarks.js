let hierarchyData = null;
let allBookmarks = []; // Store all bookmarked questions from API

/** Escape HTML special chars to prevent XSS from DB-sourced text. */
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function fetchHierarchy() {
  const response = await fetch("/api/hierarchy");
  if (!response.ok) {
    throw new Error(`Hierarchy request failed: ${response.status}`);
  }
  return response.json();
}

async function fetchBookmarks() {
  const response = await fetch("/api/user/bookmarked-questions");
  if (!response.ok) {
    throw new Error(`Bookmarks request failed: ${response.status}`);
  }
  return response.json();
}

// ------------------------------------------------------------
// Hierarchy filtering
// ------------------------------------------------------------
function getSubSubjectsFor(subjectId) {
  if (!subjectId) return [];
  return hierarchyData.subSubjects.filter((s) => s.subjectId === Number(subjectId));
}

function getTopicsFor(subSubjectId) {
  if (!subSubjectId) return [];
  return hierarchyData.topics.filter((t) => t.subSubjectId === Number(subSubjectId));
}

function getSubTopicsFor(topicId) {
  if (!topicId) return [];
  return hierarchyData.subTopics.filter((st) => st.topicId === Number(topicId));
}

// ============================================================
// DOM references
// ============================================================
const subjectSelect = document.getElementById("subject");
const subSubjectSelect = document.getElementById("sub-subject");
const topicSelect = document.getElementById("topic");
const subTopicSelect = document.getElementById("sub-topic");
const container = document.getElementById("bookmarks-container");

// ============================================================
// Dropdown helpers
// ============================================================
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

function setSubjectLoading(isLoading) {
  if (!isLoading) return;
  subjectSelect.innerHTML = "";
  const opt = document.createElement("option");
  opt.textContent = "Loading...";
  opt.value = "";
  subjectSelect.appendChild(opt);
  subjectSelect.disabled = true;
}

// ============================================================
// Filtering bookmarked questions
// ============================================================
function applyFilters() {
  const subjectId = subjectSelect.value ? Number(subjectSelect.value) : null;
  const subSubjectId = subSubjectSelect.value ? Number(subSubjectSelect.value) : null;
  const topicId = topicSelect.value ? Number(topicSelect.value) : null;
  const subTopicId = subTopicSelect.value ? Number(subTopicSelect.value) : null;

  const filtered = allBookmarks.filter((q) => {
    if (subjectId && q.subjectId !== subjectId) return false;
    if (subSubjectId && q.subSubjectId !== subSubjectId) return false;
    if (topicId && q.topicId !== topicId) return false;
    if (subTopicId && q.subTopicId !== subTopicId) return false;
    return true;
  });

  renderBookmarks(filtered);
}

// ============================================================
// Event listeners for dropdowns
// ============================================================
subjectSelect.addEventListener("change", () => {
  resetBelow(2);
  const subSubjects = getSubSubjectsFor(subjectSelect.value);
  fillSelect(subSubjectSelect, subSubjects, "subSubjectId", "name", "Choose sub subject");
  applyFilters();
});

subSubjectSelect.addEventListener("change", () => {
  resetBelow(3);
  const topics = getTopicsFor(subSubjectSelect.value);
  fillSelect(topicSelect, topics, "topicId", "name", "Choose topic");
  applyFilters();
});

topicSelect.addEventListener("change", () => {
  resetBelow(4);
  const subTopics = getSubTopicsFor(topicSelect.value);
  fillSelect(subTopicSelect, subTopics, "subTopicId", "name", "Choose sub topic");
  applyFilters();
});

subTopicSelect.addEventListener("change", () => {
  applyFilters();
});

// ============================================================
// HTML Generators for Polymorphic JSON Questions
// ============================================================
function getQuestionContentHtml(q) {
  const c = q.contentJson;
  if (!c) return `<div class="question-text">${escapeHtml(q.question)}</div>`;

  const type = q.questionType || "standard";
  let html = "";

  if (type === "standard") {
    html += `<p>${escapeHtml(c.text || q.question || "")}</p>`;
  } else if (type === "statement_evaluation") {
    if (c.preamble) html += `<p class="q-preamble">${escapeHtml(c.preamble)}</p>`;
    if (Array.isArray(c.statements)) {
      html += `<ol class="q-statements">`;
      c.statements.forEach(s => html += `<li>${escapeHtml(s.text)}</li>`);
      html += `</ol>`;
    }
    const subQ = c.sub_question || c.text;
    if (subQ) html += `<p class="q-sub-question">${escapeHtml(subQ)}</p>`;
  } else if (type === "match_columns") {
    if (c.text) html += `<p class="q-preamble">${escapeHtml(c.text)}</p>`;
    const td = c.table_data;
    if (td) {
      html += `<table class="q-match-table"><thead><tr><th>Column A</th><th>Column B</th></tr></thead><tbody>`;
      const colA = td.column_a || [];
      const colB = td.column_b || [];
      const rows = Math.max(colA.length, colB.length);
      for (let i = 0; i < rows; i++) {
        const tA = colA[i] ? `${escapeHtml(colA[i].id)}. ${escapeHtml(colA[i].text)}` : "";
        const tB = colB[i] ? `${escapeHtml(colB[i].id)}. ${escapeHtml(colB[i].text)}` : "";
        html += `<tr><td>${tA}</td><td>${tB}</td></tr>`;
      }
      html += `</tbody></table>`;
    }
  } else if (type === "assertion_reason") {
    if (c.preamble)  html += `<p class="q-preamble">${escapeHtml(c.preamble)}</p>`;
    if (c.assertion) html += `<p class="q-ar-block"><strong>Assertion (A):</strong> ${escapeHtml(c.assertion)}</p>`;
    if (c.reason)    html += `<p class="q-ar-block"><strong>Reason (R):</strong> ${escapeHtml(c.reason)}</p>`;
  } else if (type === "sequence_arrangement") {
    if (c.preamble) html += `<p class="q-preamble">${escapeHtml(c.preamble)}</p>`;
    if (Array.isArray(c.items)) {
      html += `<ol class="q-statements">`;
      c.items.forEach(s => html += `<li>${escapeHtml(s.text)}</li>`);
      html += `</ol>`;
    }
    if (c.sub_question) html += `<p class="q-sub-question">${escapeHtml(c.sub_question)}</p>`;
  } else if (type === "comprehension") {
    if (c.passage)  html += `<div class="q-passage-box">${escapeHtml(c.passage)}</div>`;
    if (c.question) html += `<p class="q-sub-question">${escapeHtml(c.question)}</p>`;
  } else {
    html += `<p>${escapeHtml(c.text || q.question || JSON.stringify(c))}</p>`;
  }
  return `<div class="question-text">${html}</div>`;
}

function getOptionsHtml(q) {
  let opts = [];
  if (Array.isArray(q.optionsJson) && q.optionsJson.length) {
    opts = q.optionsJson.map(o => ({ id: o.id, text: o.text }));
  } else {
    ['a', 'b', 'c', 'd'].forEach(key => {
      if (q[`option${key.toUpperCase()}`]) opts.push({ id: key, text: q[`option${key.toUpperCase()}`] });
    });
  }

  return opts.map(opt => {
    const isCorrect = q.correctAnswer === opt.id;
    return `
      <div class="option-item" data-correct="${isCorrect}">
        ${escapeHtml(opt.id)}) ${escapeHtml(opt.text)}
      </div>
    `;
  }).join("");
}

function getExplanationHtml(q) {
  const blocks = q.explanationJson;
  if (Array.isArray(blocks) && blocks.length) {
    let html = "";
    blocks.forEach(block => {
      if (block.type === "text") {
        html += `<p class="exp-text-block" style="margin-top:8px; white-space:pre-wrap;">${escapeHtml(block.content)}</p>`;
      } else if (block.type === "table") {
        html += `<table class="exp-table" style="margin-top:8px; width:100%; border-collapse:collapse;">`;
        if (Array.isArray(block.headers)) {
          html += `<thead><tr>`;
          block.headers.forEach(h => html += `<th style="text-align:left; border:1px solid #cbd5e1; padding:4px;">${escapeHtml(h)}</th>`);
          html += `</tr></thead>`;
        }
        if (Array.isArray(block.rows)) {
          html += `<tbody>`;
          block.rows.forEach(row => {
            html += `<tr>`;
            row.forEach(cell => html += `<td style="border:1px solid #cbd5e1; padding:4px;">${escapeHtml(cell)}</td>`);
            html += `</tr>`;
          });
          html += `</tbody>`;
        }
        html += `</table>`;
      }
    });
    return html;
  }
  return q.explanation ? `<p style="margin-top:8px">${escapeHtml(q.explanation)}</p>` : '';
}

// ============================================================
// Render bookmarked questions
// ============================================================
function renderBookmarks(questions) {
  if (questions.length === 0) {
    container.innerHTML = `<div class="empty-state">No bookmarked questions found.</div>`;
    return;
  }

  container.innerHTML = "";

  questions.forEach((q) => {
    // Find subject/topic names to display
    let tags = [];
    if (hierarchyData) {
      const subj = hierarchyData.subjects.find((s) => s.subjectId === q.subjectId);
      const topic = hierarchyData.topics.find((t) => t.topicId === q.topicId);
      if (subj) tags.push(subj.name);
      if (topic) tags.push(topic.name);
    }

    const card = document.createElement("div");
    card.className = "bookmark-card";

    // Build options
    const optionsHTML = getOptionsHtml(q);

    card.innerHTML = `
      <div class="bookmark-card-header">
        <div class="question-tags">${tags.join(" • ")}</div>
        <button class="bookmark-btn" onclick="toggleBookmark('${q.questionId}', this)">🔖</button>
      </div>
      ${getQuestionContentHtml(q)}
      <div class="options-list">${optionsHTML}</div>
      <div class="card-actions" style="display: flex; justify-content: space-between; align-items: center;">
        <button class="toggle-solution-btn">Show Solution</button>
        ${q.testId ? `<a href="/tests/${q.testId}${q.latestAttemptId ? `?mode=analysis&attemptId=${q.latestAttemptId}&qId=${q.questionId}` : `?qId=${q.questionId}`}" style="font-size: 13px; color: #3182ce; text-decoration: none; font-weight: 500;">View Source Test &rarr;</a>` : ''}
      </div>
      <div class="solution-box">
        <strong>Correct Answer: ${escapeHtml(q.correctAnswer)}</strong>
        ${getExplanationHtml(q)}
      </div>
    `;

    // Toggle solution logic
    const toggleBtn = card.querySelector(".toggle-solution-btn");
    const solutionBox = card.querySelector(".solution-box");
    const optionItems = card.querySelectorAll(".option-item");

    toggleBtn.addEventListener("click", () => {
      const isVisible = solutionBox.classList.contains("visible");
      if (isVisible) {
        solutionBox.classList.remove("visible");
        toggleBtn.textContent = "Show Solution";
        optionItems.forEach(el => el.classList.remove("correct"));
      } else {
        solutionBox.classList.add("visible");
        toggleBtn.textContent = "Hide Solution";
        optionItems.forEach(el => {
          if (el.dataset.correct === "true") el.classList.add("correct");
        });
      }
    });

    container.appendChild(card);
  });
}

// ============================================================
// Toggle Bookmark API
// ============================================================
async function toggleBookmark(questionId, btnElement) {
  try {
    const res = await fetch("/api/bookmarks/toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: 1, questionId: questionId })
    });
    
    if (!res.ok) throw new Error("Failed to toggle bookmark");
    const data = await res.json();
    
    // Update button visual
    btnElement.style.color = data.bookmarked ? "#2EBD66" : "#cbd5e0";
    
    // We don't remove the card from the UI immediately to allow them to re-bookmark it if it was a mistake.
    // Next time they reload the page or filter, it will be gone.
  } catch(e) {
    console.error(e);
  }
}

// ============================================================
// Init
// ============================================================
async function init() {
  setSubjectLoading(true);
  resetBelow(1);

  try {
    const [hData, bData] = await Promise.all([
      fetchHierarchy(),
      fetchBookmarks()
    ]);
    
    hierarchyData = hData;
    allBookmarks = bData;

    fillSelect(subjectSelect, hierarchyData.subjects, "subjectId", "name", "Choose subject");
    renderBookmarks(allBookmarks);
  } catch (err) {
    console.error("Failed to load data:", err);
    container.innerHTML = `<div class="empty-state">Failed to load bookmarks. Please try again.</div>`;
    fillSelect(subjectSelect, [], "subjectId", "name", "Failed to load subjects");
  } finally {
    setSubjectLoading(false);
  }
}

init();
