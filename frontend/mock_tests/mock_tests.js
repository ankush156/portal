/**
 * mock_tests.js
 * Handles the Mock Tests page: subject grid, category tabs,
 * test cards, and the JSON upload panel.
 */

// ── State ────────────────────────────────────────────────
let allTests = [];          // full list from API
let categories = [];        // unique category list
let activeSubject = null;   // currently selected subject name
let activeCategory = 'All'; // current tab

// ── DOM refs ──────────────────────────────────────────────
const subjectGrid  = document.getElementById('subject-grid');
const testSection  = document.getElementById('test-section');
const tabsWrap     = document.getElementById('tabs-wrap');
const cardsList    = document.getElementById('cards-list');
const emptyState   = document.getElementById('empty-state');
const breadcrumb   = document.getElementById('breadcrumb');
const bcSubject    = document.getElementById('bc-subject');

const addBtn       = document.getElementById('add-btn');
const panelOverlay = document.getElementById('panel-overlay');
const uploadPanel  = document.getElementById('upload-panel');
const panelClose   = document.getElementById('panel-close');
const panelCancel  = document.getElementById('panel-cancel');
const panelSave    = document.getElementById('panel-save');
const jsonTextarea = document.getElementById('json-textarea');
const panelError   = document.getElementById('panel-error');

const confirmOverlay = document.getElementById('confirm-overlay');
const confirmSub     = document.getElementById('confirm-sub');
const confirmCancel  = document.getElementById('confirm-cancel');
const confirmDelete  = document.getElementById('confirm-delete');
let pendingDeleteId  = null;

// ── Subject emoji map ─────────────────────────────────────
const subjectEmojis = {
  english:     '📝',
  maths:       '🔢',
  math:        '🔢',
  science:     '🔬',
  history:     '📜',
  geography:   '🌍',
  physics:     '⚛️',
  chemistry:   '🧪',
  biology:     '🧬',
  reasoning:   '🧠',
  gk:          '🌐',
  computer:    '💻',
};
function getEmoji(subject) {
  return subjectEmojis[subject?.toLowerCase()] || '📋';
}

// ── Fetch tests from API ──────────────────────────────────
async function fetchTests() {
  try {
    const res = await fetch('/api/mock-tests');
    if (!res.ok) throw new Error(`Server error ${res.status}`);
    const data = await res.json();
    allTests = data.mock_tests || [];
    categories = data.categories || [];
    render();
  } catch (err) {
    console.error('Failed to fetch mock tests:', err);
    emptyState.style.display = 'block';
    emptyState.textContent = 'Failed to load mock tests. Please refresh the page.';
  }
}

// ── Build subject strip (always visible) ─────────────────
function buildSubjectGrid() {
  // Group tests by subject
  const bySubject = {};
  allTests.forEach(t => {
    if (!bySubject[t.subject_name]) bySubject[t.subject_name] = 0;
    bySubject[t.subject_name]++;
  });

  subjectGrid.innerHTML = '';

  if (Object.keys(bySubject).length === 0) {
    emptyState.style.display = 'block';
    return;
  }
  emptyState.style.display = 'none';

  // Auto-select first subject if none selected
  if (!activeSubject) {
    activeSubject = Object.keys(bySubject)[0];
  }

  Object.entries(bySubject).forEach(([name, count]) => {
    const card = document.createElement('div');
    card.className = 'subject-card' + (activeSubject === name ? ' active' : '');
    card.innerHTML = `
      <div class="subject-icon">${getEmoji(name)}</div>
      <div class="subject-name">${name}</div>
      <div class="subject-count">${count} test${count !== 1 ? 's' : ''}</div>
    `;
    card.addEventListener('click', () => {
      activeSubject = name;
      activeCategory = 'All';
      render();
    });
    subjectGrid.appendChild(card);
  });
}

// ── Build category tabs ───────────────────────────────────
function buildTabs() {
  const subjectTests = allTests.filter(t => t.subject_name === activeSubject);
  const subjectCats = ['All', ...new Set(subjectTests.map(t => t.category))];

  tabsWrap.innerHTML = '';
  subjectCats.forEach(cat => {
    const count = cat === 'All'
      ? subjectTests.length
      : subjectTests.filter(t => t.category === cat).length;

    const btn = document.createElement('button');
    btn.className = 'tab-btn' + (activeCategory === cat ? ' active' : '');
    btn.textContent = `${cat} (${count})`;
    btn.addEventListener('click', () => {
      activeCategory = cat;
      buildTabs();
      buildCards();
    });
    tabsWrap.appendChild(btn);
  });
}

// ── Build test cards ─────────────────────────────────────
function buildCards() {
  const subjectTests = allTests.filter(t => t.subject_name === activeSubject);
  const filtered = activeCategory === 'All'
    ? subjectTests
    : subjectTests.filter(t => t.category === activeCategory);

  cardsList.innerHTML = '';

  if (filtered.length === 0) {
    cardsList.innerHTML = '<div class="empty-state"><div class="empty-icon">🔍</div><div class="empty-title">No tests in this category</div></div>';
    return;
  }

  filtered.forEach(t => {
    const hasAttempt = t.attempt_count > 0;
    const card = document.createElement('div');
    card.className = 'test-card';

    // Build left section safely (textContent prevents XSS)
    const cardLeft = document.createElement('div');
    cardLeft.className = 'card-left';

    const cardTitle = document.createElement('div');
    cardTitle.className = 'card-title';
    const titleText = document.createElement('span');
    titleText.textContent = t.mock_name;
    const freeBadge = document.createElement('span');
    freeBadge.className = 'badge-free';
    freeBadge.textContent = 'Free';
    cardTitle.appendChild(titleText);
    cardTitle.appendChild(freeBadge);

    const cardMeta = document.createElement('div');
    cardMeta.className = 'card-meta';
    const metaQ = document.createElement('span');
    metaQ.className = 'meta-item';
    metaQ.textContent = `📋 ${t.total_questions} Questions`;
    const metaCat = document.createElement('span');
    metaCat.className = 'meta-item';
    metaCat.textContent = `📁 ${t.category}`;
    cardMeta.appendChild(metaQ);
    cardMeta.appendChild(metaCat);
    if (hasAttempt) {
      const metaAttempt = document.createElement('span');
      metaAttempt.className = 'meta-item';
      metaAttempt.style.color = '#22c55e';
      metaAttempt.textContent = `✓ ${t.attempt_count} attempt${t.attempt_count > 1 ? 's' : ''}`;
      cardMeta.appendChild(metaAttempt);
    }

    cardLeft.appendChild(cardTitle);
    cardLeft.appendChild(cardMeta);

    // Build actions section
    const cardActions = document.createElement('div');
    cardActions.className = 'card-actions';

    if (hasAttempt) {
      const reBtn = document.createElement('button');
      reBtn.className = 'btn-outline';
      reBtn.textContent = 'Reattempt';
      reBtn.dataset.id = t.mock_test_id;
      reBtn.dataset.action = 'reattempt';

      const anaBtn = document.createElement('button');
      anaBtn.className = 'btn-outline';
      anaBtn.textContent = 'Analysis';
      anaBtn.dataset.id = t.mock_test_id;
      anaBtn.dataset.attempt = t.latest_attempt_id || '';
      anaBtn.dataset.test = t.latest_test_id || '';
      anaBtn.dataset.action = 'analysis';

      cardActions.appendChild(reBtn);
      cardActions.appendChild(anaBtn);
    } else {
      const startBtn = document.createElement('button');
      startBtn.className = 'btn-start';
      startBtn.textContent = 'Start Now';
      startBtn.dataset.id = t.mock_test_id;
      startBtn.dataset.action = 'start';
      cardActions.appendChild(startBtn);
    }

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-delete';
    delBtn.title = 'Delete mock test';
    delBtn.textContent = '\u{1F5D1}';
    delBtn.dataset.id = t.mock_test_id;
    delBtn.dataset.name = t.mock_name;
    delBtn.dataset.hasAttempt = hasAttempt;
    delBtn.dataset.action = 'delete';
    cardActions.appendChild(delBtn);

    card.appendChild(cardLeft);
    card.appendChild(cardActions);
    cardsList.appendChild(card);
  });

  // Event delegation for buttons
  cardsList.querySelectorAll('[data-action]').forEach(btn => {
    btn.addEventListener('click', () => handleCardAction(
      btn.dataset.action,
      btn.dataset.id,
      btn.dataset.attempt,
      btn.dataset.test,
      btn.dataset.name,
      btn.dataset.hasAttempt
    ));
  });
}

// ── Card actions ──────────────────────────────────────────
async function handleCardAction(action, mockTestId, attemptId, testId, mockName, hasAttempt) {
  if (action === 'start' || action === 'reattempt') {
    if (action === 'reattempt') {
      if (!confirm("Are you sure you want to start a new reattempt for this mock test?")) return;
    }
    try {
      const res = await fetch(`/api/mock-tests/${mockTestId}/start`, { method: 'POST' });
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
      alert('Network error: ' + err.message);
    }
  } else if (action === 'analysis') {
    if (attemptId) {
      window.location.href = `/analysis/${attemptId}`;
    } else if (testId) {
      window.location.href = `/tests/${testId}?attemptNo=1`;
    } else {
      alert('Analysis is not available for this test yet. Please attempt it first.');
    }
  } else if (action === 'delete') {
    pendingDeleteId = mockTestId;
    if (hasAttempt === 'true') {
      confirmSub.textContent = `"${mockName}" has attempts. It will be hidden but your history stays intact.`;
    } else {
      confirmSub.textContent = `"${mockName}" has no attempts and will be permanently deleted.`;
    }
    confirmOverlay.classList.add('open');
  }
}

// ── Confirm modal actions ────────────────────────────────
confirmCancel.addEventListener('click', () => {
  confirmOverlay.classList.remove('open');
  pendingDeleteId = null;
});

confirmDelete.addEventListener('click', async () => {
  if (!pendingDeleteId) return;
  confirmDelete.disabled = true;
  confirmDelete.textContent = 'Deleting...';
  try {
    const res = await fetch(`/api/mock-tests/${pendingDeleteId}`, { method: 'DELETE' });
    if (res.ok) {
      confirmOverlay.classList.remove('open');
      pendingDeleteId = null;
      await fetchTests();
    } else {
      alert('Failed to delete mock test.');
    }
  } catch (err) {
    alert('Network error: ' + err.message);
  } finally {
    confirmDelete.disabled = false;
    confirmDelete.textContent = 'Delete';
  }
});

// ── Main render ───────────────────────────────────────────
function render() {
  buildSubjectGrid();

  if (activeSubject) {
    // Update breadcrumb
    breadcrumb.style.display = 'flex';
    bcSubject.textContent = activeSubject;

    testSection.style.display = 'block';
    buildTabs();
    buildCards();
  } else {
    breadcrumb.style.display = 'none';
    testSection.style.display = 'none';
  }
}

// ── Panel helpers ─────────────────────────────────────────
function openPanel() {
  panelOverlay.classList.add('open');
  uploadPanel.classList.add('open');
  jsonTextarea.value = '';
  panelError.classList.remove('visible');
  panelError.textContent = '';
  panelSave.disabled = false;
  panelSave.textContent = '✓ Save Mock Test';
}

function closePanel() {
  panelOverlay.classList.remove('open');
  uploadPanel.classList.remove('open');
}

addBtn.addEventListener('click', openPanel);
panelClose.addEventListener('click', closePanel);
panelCancel.addEventListener('click', closePanel);
panelOverlay.addEventListener('click', closePanel);

// ── Save / Ingest ─────────────────────────────────────────
panelSave.addEventListener('click', async () => {
  panelError.classList.remove('visible');

  let parsed;
  try {
    parsed = JSON.parse(jsonTextarea.value.trim());
  } catch (e) {
    panelError.textContent = 'Invalid JSON. Please check the format and try again.';
    panelError.classList.add('visible');
    return;
  }

  panelSave.disabled = true;
  panelSave.textContent = 'Saving...';

  try {
    const res = await fetch('/api/mock-tests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ json_data: parsed }),
    });

    const result = await res.json();

    if (!res.ok) {
      throw new Error(result.detail || 'Server error');
    }

    closePanel();
    await fetchTests();

    // Auto-select the subject of the newly added test
    if (result.mock_test_id) {
      const newTest = allTests.find(t => t.mock_test_id === result.mock_test_id);
      if (newTest) {
        activeSubject = newTest.subject_name;
        activeCategory = 'All';
        render();
      }
    }
  } catch (err) {
    panelError.textContent = err.message || 'Failed to save. Please try again.';
    panelError.classList.add('visible');
    panelSave.disabled = false;
    panelSave.textContent = '✓ Save Mock Test';
  }
});

// ── Init ──────────────────────────────────────────────────
fetchTests();
