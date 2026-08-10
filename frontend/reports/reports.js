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
    reportsList.innerHTML = `<div class="loading-state"><p>No ${currentTab} reports found.</p></div>`;
    return;
  }

  reports.forEach(r => {
    const card = document.createElement('div');
    card.className = 'report-card';
    
    // Check if options exist to prevent errors, though they should
    const dateStr = new Date(r.created_at).toLocaleString();
    
    card.innerHTML = `
      <div class="report-header">
        <div class="report-meta">
          <span class="report-reason">${r.reason}</span>
          <span class="report-date">${dateStr} | Report ID: ${r.report_id.split('-')[0]}...</span>
        </div>
      </div>
      
      ${r.comments ? `<div class="report-comments">"${r.comments}"</div>` : ''}
      
      <div class="question-preview">
        <div class="q-text">${r.question}</div>
        <div class="q-options">
          <div class="q-opt ${r.correct_answer === 'a' ? 'correct' : ''}">A: ${r.option_a}</div>
          <div class="q-opt ${r.correct_answer === 'b' ? 'correct' : ''}">B: ${r.option_b}</div>
          <div class="q-opt ${r.correct_answer === 'c' ? 'correct' : ''}">C: ${r.option_c}</div>
          <div class="q-opt ${r.correct_answer === 'd' ? 'correct' : ''}">D: ${r.option_d}</div>
        </div>
      </div>
      
      <div class="report-actions">
        <button class="btn btn-primary" onclick="openEditModal('${r.report_id}')">Edit Question</button>
        <button class="btn btn-danger" onclick="deleteQuestion('${r.question_id}')">Delete Question</button>
        ${currentTab === 'pending' ? `<button class="btn btn-success" onclick="markSolved('${r.report_id}')">Mark as Solved</button>` : ''}
      </div>
    `;
    
    reportsList.appendChild(card);
  });
}

function openEditModal(reportId) {
  const report = reports.find(r => r.report_id === reportId);
  if (!report) return;
  
  editingReportId = report.report_id;
  editingQuestionId = report.question_id;
  
  inputQText.value = report.question;
  inputOptA.value = report.option_a;
  inputOptB.value = report.option_b;
  inputOptC.value = report.option_c;
  inputOptD.value = report.option_d;
  selectCorrect.value = report.correct_answer;
  inputExp.value = report.explanation || '';
  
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
  
  const payload = {
    question: inputQText.value.trim(),
    option_a: inputOptA.value.trim(),
    option_b: inputOptB.value.trim(),
    option_c: inputOptC.value.trim(),
    option_d: inputOptD.value.trim(),
    correct_answer: selectCorrect.value,
    explanation: inputExp.value.trim() || null
  };
  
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

async function deleteQuestion(questionId) {
  if (!confirm("Are you sure you want to delete this question? It will no longer appear in future tests.")) return;
  
  try {
    const res = await fetch(`/api/questions/${questionId}`, { method: 'DELETE' });
    if (res.ok) {
      alert("Question deleted.");
      fetchReports();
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
    }
  } catch (err) {
    alert("Error marking report as solved.");
  }
}

// Init
fetchReports();
