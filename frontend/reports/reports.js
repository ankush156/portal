function renderQuestionContent(el, q) {
  el.innerHTML = "";
  const c = q.content_json;

  if (!c) {
    el.textContent = q.question || "";
    return;
  }

  const type = q.question_type || "standard";

  if (type === "standard") {
    const p = document.createElement("p");
    p.textContent = c.text || q.question || "";
    el.appendChild(p);

  } else if (type === "statement_evaluation") {
    if (c.preamble) {
      const pre = document.createElement("p");
      pre.className = "q-preamble";
      pre.textContent = c.preamble;
      el.appendChild(pre);
    }
    if (Array.isArray(c.statements)) {
      const ol = document.createElement("ol");
      ol.className = "q-statements";
      c.statements.forEach(s => {
        const li = document.createElement("li");
        li.textContent = s.text;
        ol.appendChild(li);
      });
      el.appendChild(ol);
    }
    const subQ = c.sub_question || c.text;
    if (subQ) {
      const sq = document.createElement("p");
      sq.className = "q-sub-question";
      sq.textContent = subQ;
      el.appendChild(sq);
    }

  } else if (type === "match_columns") {
    if (c.text) {
      const pre = document.createElement("p");
      pre.className = "q-preamble";
      pre.textContent = c.text;
      el.appendChild(pre);
    }
    const td = c.table_data;
    if (td) {
      const table = document.createElement("table");
      table.className = "q-match-table";
      const thead = document.createElement("thead");
      thead.innerHTML = `<tr><th>Column A</th><th>Column B</th></tr>`;
      table.appendChild(thead);
      const tbody = document.createElement("tbody");
      const colA = td.column_a || [];
      const colB = td.column_b || [];
      const rows = Math.max(colA.length, colB.length);
      for (let i = 0; i < rows; i++) {
        const tr = document.createElement("tr");
        const tdA = document.createElement("td");
        tdA.textContent = colA[i] ? `${colA[i].id}. ${colA[i].text}` : "";
        const tdB = document.createElement("td");
        tdB.textContent = colB[i] ? `${colB[i].id}. ${colB[i].text}` : "";
        tr.appendChild(tdA);
        tr.appendChild(tdB);
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      el.appendChild(table);
    }

  } else if (type === "assertion_reason") {
    if (c.preamble) {
      const pre = document.createElement("p");
      pre.className = "q-preamble";
      pre.textContent = c.preamble;
      el.appendChild(pre);
    }
    [["Assertion (A)", c.assertion], ["Reason (R)", c.reason]].forEach(([label, text]) => {
      if (!text) return;
      const p = document.createElement("p");
      p.className = "q-ar-block";
      p.innerHTML = `<strong>${label}:</strong> ${text}`;
      el.appendChild(p);
    });

  } else if (type === "sequence_arrangement") {
    if (c.preamble) {
      const pre = document.createElement("p");
      pre.className = "q-preamble";
      pre.textContent = c.preamble;
      el.appendChild(pre);
    }
    if (Array.isArray(c.items)) {
      const ol = document.createElement("ol");
      ol.className = "q-statements";
      c.items.forEach(item => {
        const li = document.createElement("li");
        li.textContent = item.text;
        ol.appendChild(li);
      });
      el.appendChild(ol);
    }
    if (c.sub_question) {
      const sq = document.createElement("p");
      sq.className = "q-sub-question";
      sq.textContent = c.sub_question;
      el.appendChild(sq);
    }

  } else if (type === "comprehension") {
    if (c.passage) {
      const box = document.createElement("div");
      box.className = "q-passage-box";
      box.textContent = c.passage;
      el.appendChild(box);
    }
    if (c.question) {
      const p = document.createElement("p");
      p.className = "q-sub-question";
      p.textContent = c.question;
      el.appendChild(p);
    }

  } else {
    el.textContent = c.text || q.question || JSON.stringify(c);
  }
}

function renderOptionsPreview(el, q) {
  el.innerHTML = "";

  let opts = [];
  if (Array.isArray(q.options_json) && q.options_json.length) {
    opts = q.options_json.map(o => ({ id: o.id, text: o.text }));
  } else {
    ['a', 'b', 'c', 'd'].forEach(key => {
      const t = q[`option_${key}`];
      if (t) opts.push({ id: key, text: t });
    });
  }

  opts.forEach(({ id, text }) => {
    const optDiv = document.createElement("div");
    optDiv.className = "q-opt";
    if (id === q.correct_answer) {
      optDiv.classList.add("correct");
    }
    optDiv.textContent = `${id.toUpperCase()}: ${text}`;
    el.appendChild(optDiv);
  });
}

let currentTab = 'pending';
let reports = [];

const tabsWrap = document.getElementById('tabs-wrap');
const reportsList = document.getElementById('reports-list');

// Modal Elements
const editModal = document.getElementById('edit-modal');
const btnCloseModal = document.getElementById('edit-modal-close');
const btnSaveEdit = document.getElementById('save-edit-btn');
const inputQText = document.getElementById('edit-q-text');
const inputOptA = document.getElementById('edit-opt-a');
const inputOptB = document.getElementById('edit-opt-b');
const inputOptC = document.getElementById('edit-opt-c');
const inputOptD = document.getElementById('edit-opt-d');
const selectCorrect = document.getElementById('edit-correct-ans');
const inputExp = document.getElementById('edit-explanation');

let editingReportId = null;
let editingQuestionId = null;

// Tab logic
tabsWrap.addEventListener('click', (e) => {
  if (e.target.tagName === 'BUTTON') {
    tabsWrap.querySelectorAll('button').forEach(b => b.classList.remove('active'));
    e.target.classList.add('active');
    currentTab = e.target.dataset.tab;
    fetchReports();
  }
});

async function fetchReports() {
  reportsList.innerHTML = `<div class="loading-state"><div class="spinner"></div><p>Loading reports…</p></div>`;
  try {
    const res = await fetch(`/api/reports?status=${currentTab}`);
    reports = await res.json();
    renderReports();
  } catch (err) {
    reportsList.innerHTML = `<div class="error-state">Failed to load reports.</div>`;
  }
}

function renderReports() {
  reportsList.innerHTML = '';

  if (reports.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'loading-state';
    const emptyP = document.createElement('p');
    emptyP.textContent = `No ${currentTab} reports found.`;
    empty.appendChild(emptyP);
    reportsList.appendChild(empty);
    return;
  }

  reports.forEach(r => {
    const card = document.createElement('div');
    card.className = 'report-card';

    // --- Header (safe DOM construction — no innerHTML for user data) ---
    const header = document.createElement('div');
    header.className = 'report-header';
    const meta = document.createElement('div');
    meta.className = 'report-meta';

    const reasonSpan = document.createElement('span');
    reasonSpan.className = 'report-reason';
    reasonSpan.textContent = r.reason;          // textContent — safe

    const dateStr = new Date(r.created_at).toLocaleString();
    const dateSpan = document.createElement('span');
    dateSpan.className = 'report-date';
    dateSpan.textContent = `${dateStr} | Report ID: ${r.report_id.split('-')[0]}...`;

    meta.appendChild(reasonSpan);
    meta.appendChild(dateSpan);
    header.appendChild(meta);
    card.appendChild(header);

    // --- Optional comments (safe) ---
    if (r.comments) {
      const commentsDiv = document.createElement('div');
      commentsDiv.className = 'report-comments';
      commentsDiv.textContent = `"${r.comments}"`; // textContent — safe
      card.appendChild(commentsDiv);
    }

    // --- Question preview ---
    const previewContainer = document.createElement('div');
    previewContainer.className = 'question-preview';
    previewContainer.id = `preview-${r.report_id}`;
    card.appendChild(previewContainer);

    const qTextDiv = document.createElement('div');
    qTextDiv.className = 'q-text';
    renderQuestionContent(qTextDiv, r);
    previewContainer.appendChild(qTextDiv);

    const qOptionsDiv = document.createElement('div');
    qOptionsDiv.className = 'q-options';
    renderOptionsPreview(qOptionsDiv, r);
    previewContainer.appendChild(qOptionsDiv);

    // --- Actions (IDs are UUIDs from the server — safe to inline) ---
    const actions = document.createElement('div');
    actions.className = 'report-actions';

    const editBtn = document.createElement('button');
    editBtn.className = 'btn btn-primary';
    editBtn.textContent = 'Edit Question';
    editBtn.addEventListener('click', () => openEditModal(r.report_id));

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn btn-danger';
    deleteBtn.textContent = 'Delete Question';
    deleteBtn.addEventListener('click', () => deleteQuestion(r.question_id, r.report_id));

    actions.appendChild(editBtn);
    actions.appendChild(deleteBtn);

    if (currentTab === 'pending') {
      const solveBtn = document.createElement('button');
      solveBtn.className = 'btn btn-success';
      solveBtn.textContent = 'Mark as Solved';
      solveBtn.addEventListener('click', () => markSolved(r.report_id));
      actions.appendChild(solveBtn);
    }

    card.appendChild(actions);
    reportsList.appendChild(card);
  });
}

const toggleJsonBtn = document.getElementById('advanced-json-toggle');
const simpleEditMode = document.getElementById('simple-edit-mode');
const advancedEditMode = document.getElementById('advanced-edit-mode');
const editJsonText = document.getElementById('edit-json-text');
const editJsonCorrectAns = document.getElementById('edit-json-correct-ans');

// Single source of truth for toggling edit mode — used by both the
// checkbox listener and openEditModal to avoid duplicated display logic.
function setEditMode(isJson) {
  toggleJsonBtn.checked = isJson;
  simpleEditMode.style.display = isJson ? 'none' : 'block';
  advancedEditMode.style.display = isJson ? 'block' : 'none';
}

toggleJsonBtn.addEventListener('change', (e) => setEditMode(e.target.checked));

function openEditModal(reportId) {
  const report = reports.find(r => r.report_id === reportId);
  if (!report) return;
  
  editingReportId = report.report_id;
  editingQuestionId = report.question_id;
  
  // Populate simple UI
  inputQText.value = report.question;
  inputOptA.value = report.option_a;
  inputOptB.value = report.option_b;
  inputOptC.value = report.option_c;
  inputOptD.value = report.option_d;
  selectCorrect.value = report.correct_answer;
  inputExp.value = report.explanation || '';

  // Populate advanced JSON UI
  editJsonCorrectAns.value = report.correct_answer;
  const jsonRep = {
    question_type: report.question_type || 'standard',
    content_json: report.content_json || { text: report.question },
    options_json: report.options_json || [
      { id: 'a', text: report.option_a },
      { id: 'b', text: report.option_b },
      { id: 'c', text: report.option_c },
      { id: 'd', text: report.option_d }
    ],
    explanation_json: report.explanation_json || (report.explanation ? [{ type: 'text', content: report.explanation }] : null)
  };
  editJsonText.value = JSON.stringify(jsonRep, null, 2);

  // Auto-switch to JSON mode if it's a complex question type
  setEditMode(report.question_type && report.question_type !== 'standard');
  
  editModal.classList.add('open');
}

function closeEditModal() {
  editModal.classList.remove('open');
  editingReportId = null;
  editingQuestionId = null;
}

btnCloseModal.addEventListener('click', closeEditModal);

btnSaveEdit.addEventListener('click', async () => {
  if (!editingQuestionId) return;
  
  btnSaveEdit.disabled = true;
  btnSaveEdit.textContent = 'Saving...';
  
  let payload = {};

  if (toggleJsonBtn.checked) {
    try {
      const parsed = JSON.parse(editJsonText.value);
      payload = {
        question_type: parsed.question_type,
        content_json: parsed.content_json,
        options_json: parsed.options_json,
        explanation_json: parsed.explanation_json,
        correct_answer: editJsonCorrectAns.value,
      };
    } catch (e) {
      alert("Invalid JSON format. Please check your syntax.");
      btnSaveEdit.disabled = false;
      btnSaveEdit.textContent = 'Save Changes';
      return;
    }
  } else {
    payload = {
      question: inputQText.value.trim(),
      option_a: inputOptA.value.trim(),
      option_b: inputOptB.value.trim(),
      option_c: inputOptC.value.trim(),
      option_d: inputOptD.value.trim(),
      correct_answer: selectCorrect.value,
      explanation: inputExp.value.trim() || null
    };
  }
  
  try {
    const res = await fetch(`/api/questions/${editingQuestionId}/edit`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    
    if (res.ok) {
      alert("Question updated successfully.");
      closeEditModal();
      fetchReports();
    } else {
      alert("Failed to update question.");
    }
  } catch (err) {
    alert(err.message);
  } finally {
    btnSaveEdit.disabled = false;
    btnSaveEdit.textContent = 'Save Changes';
  }
});

async function deleteQuestion(questionId, reportId) {
  if (!confirm("Are you sure you want to delete this question? It will no longer appear in future tests.")) return;
  
  try {
    const res = await fetch(`/api/questions/${questionId}`, { method: 'DELETE' });
    if (res.ok) {
      // Also mark the associated report as solved so it doesn't linger as orphaned
      if (reportId) {
        await fetch(`/api/reports/${reportId}/solve`, { method: 'PATCH' });
      }
      alert("Question deleted.");
      fetchReports();
    } else {
      alert("Failed to delete question.");
    }
  } catch (err) {
    alert("Error deleting question.");
  }
}

async function markSolved(reportId) {
  try {
    const res = await fetch(`/api/reports/${reportId}/solve`, { method: 'PATCH' });
    if (res.ok) {
      fetchReports();
    } else {
      alert("Failed to mark report as solved. Please try again.");
    }
  } catch (err) {
    alert("Error marking report as solved.");
  }
}

// Init
fetchReports();
