/**
 * custom_test_view.js
 * Handles the detail view for a single custom mock test.
 * Shows questions with Move/Remove actions.
 * Provides "Take Test" and "Practice" mode buttons.
 */

// ── State ──────────────────────────────────────────────────
const customTestId = window.location.pathname.split('/').pop();
let meta         = null;
let questions    = [];
let allUserTests = [];       // for the move modal dropdowns
let pendingRemoveId = null;
let pendingMoveQuestionId = null;

// ── DOM refs ───────────────────────────────────────────────
const testTitle     = document.getElementById('test-title');
const btnPractice   = document.getElementById('btn-practice');
const btnTest       = document.getElementById('btn-test');
const metaSubject   = document.getElementById('meta-subject');
const metaCategory  = document.getElementById('meta-category');
const metaCount     = document.getElementById('meta-count');
const questionsList = document.getElementById('questions-list');
const emptyState    = document.getElementById('empty-state');

// Move modal
const moveOverlay    = document.getElementById('move-overlay');
const moveModal      = document.getElementById('move-modal');
const moveModalClose = document.getElementById('move-modal-close');
const moveCancel     = document.getElementById('move-cancel');
const moveConfirm    = document.getElementById('move-confirm');
const moveSubjectSel = document.getElementById('move-subject');
const moveCategorySel= document.getElementById('move-category');
const moveTestSel    = document.getElementById('move-test');
const moveError      = document.getElementById('move-error');

// Remove confirm modal
const confirmOverlay = document.getElementById('confirm-overlay');
const confirmCancel  = document.getElementById('confirm-cancel');
const confirmDelete  = document.getElementById('confirm-delete');

// ── Load data ──────────────────────────────────────────────
async function loadTest() {
  try {
    const res = await fetch(`/api/hand-pick/${customTestId}`);
    if (!res.ok) {
      if (res.status === 404) {
        testTitle.textContent = 'Test not found';
        return;
      }
      throw new Error(`Server error ${res.status}`);
    }
    const data = await res.json();
    meta      = data.meta;
    questions = data.questions;
    render();
  } catch (err) {
    console.error('Failed to load custom test:', err);
    testTitle.textContent = 'Error loading test';
  }
}

async function loadAllTests() {
  try {
    const res = await fetch('/api/hand-pick');
    const data = await res.json();
    allUserTests = (data.custom_tests || []).filter(t => t.custom_mock_test_id !== customTestId);
  } catch (err) {
    console.error('Failed to load user tests:', err);
  }
}

// ── Render ─────────────────────────────────────────────────
function render() {
  testTitle.textContent = meta.name;
  metaSubject.textContent  = `📚 ${meta.subject_name}`;
  metaCategory.textContent = `📁 ${meta.category}`;
  metaCount.textContent    = `📋 ${meta.total_questions} Question${meta.total_questions !== 1 ? 's' : ''}`;

  const hasQuestions = questions.length > 0;
  btnTest.disabled     = !hasQuestions;
  btnPractice.disabled = !hasQuestions;

  emptyState.style.display = hasQuestions ? 'none' : 'block';
  questionsList.innerHTML  = '';

  questions.forEach((q, idx) => {
    const card = createQuestionCard(q, idx + 1);
    questionsList.appendChild(card);
  });
}

// ── Question card builder ─────────────────────────────────
function createQuestionCard(q, num) {
  const card = document.createElement('div');
  card.className = 'question-card';

  // Header row
  const header = document.createElement('div');
  header.className = 'q-header';

  const numBadge = document.createElement('span');
  numBadge.className = 'q-number';
  numBadge.textContent = `Q${num}`;

  const tags = document.createElement('div');
  tags.className = 'q-tags';
  if (q.topic_name)     addTag(tags, q.topic_name);
  if (q.sub_topic_name) addTag(tags, q.sub_topic_name);

  const actions = document.createElement('div');
  actions.className = 'q-actions';

  const moveBtn = document.createElement('button');
  moveBtn.className = 'btn-move';
  moveBtn.textContent = '→ Move';
  moveBtn.addEventListener('click', () => openMoveModal(q.question_id));

  const removeBtn = document.createElement('button');
  removeBtn.className = 'btn-remove';
  removeBtn.textContent = '✕ Remove';
  removeBtn.addEventListener('click', () => showRemoveConfirm(q.question_id));

  actions.appendChild(moveBtn);
  actions.appendChild(removeBtn);
  header.appendChild(numBadge);
  header.appendChild(tags);
  header.appendChild(actions);

  // Question text
  const questionText = document.createElement('div');
  questionText.className = 'q-text';
  questionText.textContent = getQuestionText(q);

  // Options
  const opts = document.createElement('div');
  opts.className = 'q-options';
  ['a', 'b', 'c', 'd'].forEach(key => {
    const optionText = getOptionText(q, key);
    const isCorrect  = q.correct_answer === key;
    const optEl = document.createElement('div');
    optEl.className = 'q-option' + (isCorrect ? ' correct' : '');

    const label = document.createElement('span');
    label.className = 'opt-label';
    label.textContent = key.toUpperCase();

    const text = document.createElement('span');
    text.className = 'opt-text';
    text.textContent = optionText;

    optEl.appendChild(label);
    optEl.appendChild(text);
    opts.appendChild(optEl);
  });

  card.appendChild(header);
  card.appendChild(questionText);
  card.appendChild(opts);

  return card;
}

function addTag(container, text) {
  const tag = document.createElement('span');
  tag.className = 'q-tag';
  tag.textContent = text;
  container.appendChild(tag);
}

function getQuestionText(q) {
  if (q.content_json) {
    try {
      const c = typeof q.content_json === 'string' ? JSON.parse(q.content_json) : q.content_json;
      return c.text || c.preamble || q.question || '';
    } catch { /**/ }
  }
  return q.question || '';
}

function getOptionText(q, key) {
  if (q.options_json) {
    try {
      const opts = typeof q.options_json === 'string' ? JSON.parse(q.options_json) : q.options_json;
      const found = opts.find(o => o.id === key);
      if (found) return found.text || '';
    } catch { /**/ }
  }
  return q[`option_${key}`] || '';
}

// ── Take Test ─────────────────────────────────────────────
btnTest.addEventListener('click', async () => {
  btnTest.disabled = true;
  btnTest.textContent = 'Starting...';
  try {
    const res = await fetch(`/api/hand-pick/${customTestId}/start-test`, { method: 'POST' });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Failed to start test.');
    }
    const data = await res.json();
    window.location.href = `/tests/${data.test_id}?attemptNo=${data.next_attempt_no}`;
  } catch (err) {
    alert(err.message);
    btnTest.disabled = false;
    btnTest.textContent = '📋 Take Test';
  }
});

// ── Practice Mode (redirects to full practice-session page) ──
btnPractice.addEventListener('click', async () => {
  btnPractice.disabled = true;
  btnPractice.textContent = 'Loading...';
  try {
    const res = await fetch(`/api/hand-pick/${customTestId}/practice-questions`);
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Failed to load practice questions.');
    }
    const data = await res.json();

    // Remap snake_case fields → camelCase so practice-session.js renders correctly
    // MySQL returns JSON columns as strings — parse them so the renderers get proper objects
    const remapped = data.questions.map(q => {
      const parse = v => {
        if (!v) return v;
        try { return typeof v === 'string' ? JSON.parse(v) : v; } catch { return v; }
      };
      return {
        questionId:      q.question_id,
        question:        q.question,
        questionType:    q.question_type,
        contentJson:     parse(q.content_json),
        optionsJson:     parse(q.options_json),
        optionA:         q.option_a,
        optionB:         q.option_b,
        optionC:         q.option_c,
        optionD:         q.option_d,
        correctAnswer:   q.correct_answer,
        explanation:     q.explanation,
        explanationJson: parse(q.explanation_json),
        askedIn:         q.asked_in,
        isActive:        q.is_active,
        isReported:      q.is_reported,
      };
    });

    sessionStorage.setItem('practiceQuestions', JSON.stringify(remapped));
    window.location.href = '/practice/session/handpick';
  } catch (err) {
    alert(err.message);
    btnPractice.disabled = false;
    btnPractice.textContent = '📖 Practice';
  }
});

// ── Remove question ───────────────────────────────────────
function showRemoveConfirm(questionId) {
  pendingRemoveId = questionId;
  confirmOverlay.classList.add('open');
}

confirmCancel.addEventListener('click', () => {
  confirmOverlay.classList.remove('open');
  pendingRemoveId = null;
});

confirmDelete.addEventListener('click', async () => {
  if (!pendingRemoveId) return;
  try {
    const res = await fetch(`/api/hand-pick/${customTestId}/questions/${pendingRemoveId}`, {
      method: 'DELETE'
    });
    if (!res.ok) throw new Error('Failed to remove question.');
    confirmOverlay.classList.remove('open');
    pendingRemoveId = null;
    await loadTest();
  } catch (err) {
    console.error(err);
  }
});

// ── Move modal ────────────────────────────────────────────
function openMoveModal(questionId) {
  pendingMoveQuestionId = questionId;
  moveError.textContent = '';
  moveConfirm.disabled = true;

  // Populate subject dropdown
  const subjects = [...new Set(allUserTests.map(t => t.subject_name))];
  moveSubjectSel.innerHTML = '<option value="">-- Select Subject --</option>';
  subjects.forEach(s => {
    const opt = document.createElement('option');
    opt.value = s;
    opt.textContent = s;
    moveSubjectSel.appendChild(opt);
  });

  moveCategorySel.innerHTML = '<option value="">-- Select Category --</option>';
  moveCategorySel.disabled = true;
  moveTestSel.innerHTML = '<option value="">-- Select Test --</option>';
  moveTestSel.disabled = true;

  moveOverlay.classList.add('open');
  moveModal.classList.add('open');
}

function closeMoveModal() {
  moveOverlay.classList.remove('open');
  moveModal.classList.remove('open');
  pendingMoveQuestionId = null;
}

moveModalClose.addEventListener('click', closeMoveModal);
moveCancel.addEventListener('click', closeMoveModal);
moveOverlay.addEventListener('click', closeMoveModal);

moveSubjectSel.addEventListener('change', () => {
  const subject = moveSubjectSel.value;
  moveCategorySel.innerHTML = '<option value="">-- Select Category --</option>';
  moveCategorySel.disabled = true;
  moveTestSel.innerHTML = '<option value="">-- Select Test --</option>';
  moveTestSel.disabled = true;
  moveConfirm.disabled = true;

  if (!subject) return;

  const cats = [...new Set(allUserTests.filter(t => t.subject_name === subject).map(t => t.category))];
  cats.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c;
    opt.textContent = c;
    moveCategorySel.appendChild(opt);
  });
  moveCategorySel.disabled = false;
});

moveCategorySel.addEventListener('change', () => {
  const subject  = moveSubjectSel.value;
  const category = moveCategorySel.value;
  moveTestSel.innerHTML = '<option value="">-- Select Test --</option>';
  moveTestSel.disabled = true;
  moveConfirm.disabled = true;

  if (!category) return;

  const tests = allUserTests.filter(t => t.subject_name === subject && t.category === category);
  tests.forEach(t => {
    const opt = document.createElement('option');
    opt.value = t.custom_mock_test_id;
    opt.textContent = t.name;
    moveTestSel.appendChild(opt);
  });
  moveTestSel.disabled = tests.length === 0;
});

moveTestSel.addEventListener('change', () => {
  moveConfirm.disabled = !moveTestSel.value;
});

moveConfirm.addEventListener('click', async () => {
  const toTestId = moveTestSel.value;
  if (!toTestId || !pendingMoveQuestionId) return;

  moveConfirm.disabled = true;
  moveError.textContent = '';

  try {
    const res = await fetch(`/api/hand-pick/${customTestId}/move-question`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question_id: pendingMoveQuestionId,
        to_custom_mock_test_id: toTestId,
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || 'Move failed.');
    }
    closeMoveModal();
    await loadTest();
  } catch (err) {
    moveError.textContent = err.message;
    moveConfirm.disabled = false;
  }
});

// ── Init ──────────────────────────────────────────────────
Promise.all([loadTest(), loadAllTests()]);
