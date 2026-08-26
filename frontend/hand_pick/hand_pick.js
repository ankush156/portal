/**
 * hand_pick.js
 * Handles the Hand Pick dashboard: subject grid, category tabs,
 * custom test cards, and the create test modal.
 */

// ── State ─────────────────────────────────────────────────
let allTests      = [];
let activeSubject = null;
let activeCategory = 'All';

// ── DOM refs ───────────────────────────────────────────────
const subjectGrid    = document.getElementById('subject-grid');
const testSection    = document.getElementById('test-section');
const tabsWrap       = document.getElementById('tabs-wrap');
const cardsList      = document.getElementById('cards-list');
const emptyState     = document.getElementById('empty-state');
const breadcrumb     = document.getElementById('breadcrumb');
const bcSubject      = document.getElementById('bc-subject');

const addBtn         = document.getElementById('add-btn');
const modalOverlay   = document.getElementById('modal-overlay');
const createModal    = document.getElementById('create-modal');
const modalClose     = document.getElementById('modal-close');
const modalCancel    = document.getElementById('modal-cancel');
const modalSave      = document.getElementById('modal-save');
const fieldName      = document.getElementById('field-name');
const fieldSubject   = document.getElementById('field-subject');
const fieldCategory  = document.getElementById('field-category');
const modalError     = document.getElementById('modal-error');
const subjectSuggestions = document.getElementById('subject-suggestions');

const confirmOverlay = document.getElementById('confirm-overlay');
const confirmSub     = document.getElementById('confirm-sub');
const confirmCancel  = document.getElementById('confirm-cancel');
const confirmDelete  = document.getElementById('confirm-delete');
let pendingDeleteId  = null;

// ── Subject emoji map ─────────────────────────────────────
const subjectEmojis = {
  english: '📝', maths: '🔢', math: '🔢', science: '🔬',
  history: '📜', geography: '🌍', physics: '⚛️', chemistry: '🧪',
  biology: '🧬', reasoning: '🧠', gk: '🌐', computer: '💻',
};
function getEmoji(subject) {
  return subjectEmojis[subject?.toLowerCase()] || '📋';
}

// ── Fetch tests from API ──────────────────────────────────
async function fetchTests() {
  try {
    const [hpRes, hierRes] = await Promise.all([
      fetch('/api/hand-pick'),
      fetch('/api/hierarchy')
    ]);
    
    if (!hpRes.ok) throw new Error(`Server error ${hpRes.status}`);
    const data = await hpRes.json();
    allTests = data.custom_tests || [];

    // Populate subject datalist from global hierarchy
    subjectSuggestions.innerHTML = '';
    if (hierRes.ok) {
      const hierData = await hierRes.json();
      (hierData.subjects || []).forEach(s => {
        const opt = document.createElement('option');
        opt.value = s.name;
        subjectSuggestions.appendChild(opt);
      });
    }

    // Populate category datalist from previously used custom categories
    const catSuggestions = document.getElementById('category-suggestions');
    if (catSuggestions) {
      catSuggestions.innerHTML = '';
      (data.categories || []).forEach(c => {
        const opt = document.createElement('option');
        opt.value = c;
        catSuggestions.appendChild(opt);
      });
    }

    render();
  } catch (err) {
    console.error('Failed to fetch hand-pick tests:', err);
    emptyState.style.display = 'block';
    emptyState.querySelector('.empty-sub').textContent = 'Failed to load. Please refresh.';
  }
}

// ── Render ────────────────────────────────────────────────
function render() {
  buildSubjectGrid();
  if (activeSubject) {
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

// ── Subject strip ─────────────────────────────────────────
function buildSubjectGrid() {
  const bySubject = {};
  allTests.forEach(t => {
    if (!bySubject[t.subject_name]) bySubject[t.subject_name] = 0;
    bySubject[t.subject_name]++;
  });

  subjectGrid.innerHTML = '';

  if (Object.keys(bySubject).length === 0) {
    emptyState.style.display = 'block';
    testSection.style.display = 'none';
    breadcrumb.style.display = 'none';
    return;
  }
  emptyState.style.display = 'none';

  if (!activeSubject) activeSubject = Object.keys(bySubject)[0];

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

// ── Category tabs ─────────────────────────────────────────
function buildTabs() {
  const subjectTests = allTests.filter(t => t.subject_name === activeSubject);
  const cats = ['All', ...new Set(subjectTests.map(t => t.category))];

  tabsWrap.innerHTML = '';
  cats.forEach(cat => {
    const count = cat === 'All' ? subjectTests.length : subjectTests.filter(t => t.category === cat).length;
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

// ── Test cards ────────────────────────────────────────────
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
    const card = document.createElement('div');
    card.className = 'test-card';

    const cardLeft = document.createElement('div');
    cardLeft.className = 'card-left';

    const title = document.createElement('div');
    title.className = 'card-title';
    title.textContent = t.name;

    const meta = document.createElement('div');
    meta.className = 'card-meta';

    const metaQ = document.createElement('span');
    metaQ.className = 'meta-item';
    metaQ.textContent = `📋 ${t.total_questions} Question${t.total_questions !== 1 ? 's' : ''}`;

    const metaCat = document.createElement('span');
    metaCat.className = 'meta-item';
    metaCat.textContent = `📁 ${t.category}`;

    meta.appendChild(metaQ);
    meta.appendChild(metaCat);
    cardLeft.appendChild(title);
    cardLeft.appendChild(meta);

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const openBtn = document.createElement('button');
    openBtn.className = 'btn-open';
    openBtn.textContent = 'Open';
    openBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      window.location.href = `/hand-pick/${t.custom_mock_test_id}`;
    });

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-delete-card';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      showDeleteConfirm(t.custom_mock_test_id, t.name);
    });

    actions.appendChild(openBtn);
    actions.appendChild(delBtn);

    card.appendChild(cardLeft);
    card.appendChild(actions);

    card.addEventListener('click', () => {
      window.location.href = `/hand-pick/${t.custom_mock_test_id}`;
    });

    cardsList.appendChild(card);
  });
}

// ── Create modal ──────────────────────────────────────────
function openModal() {
  fieldName.value = '';
  fieldSubject.value = '';
  fieldCategory.value = '';
  modalError.textContent = '';
  modalOverlay.classList.add('open');
  createModal.classList.add('open');
  fieldName.focus();
}

function closeModal() {
  modalOverlay.classList.remove('open');
  createModal.classList.remove('open');
}

addBtn.addEventListener('click', openModal);
modalClose.addEventListener('click', closeModal);
modalCancel.addEventListener('click', closeModal);
modalOverlay.addEventListener('click', closeModal);

modalSave.addEventListener('click', async () => {
  const name     = fieldName.value.trim();
  const subject  = fieldSubject.value.trim();
  const category = fieldCategory.value.trim();

  if (!name || !subject || !category) {
    modalError.textContent = 'Please fill in all three fields.';
    return;
  }

  modalSave.disabled = true;
  modalError.textContent = '';

  try {
    const res = await fetch('/api/hand-pick', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, subject, category }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Failed to create test.');

    closeModal();
    // Navigate directly to the new test
    window.location.href = `/hand-pick/${data.custom_mock_test_id}`;
  } catch (err) {
    modalError.textContent = err.message;
    modalSave.disabled = false;
  }
});

// ── Delete confirm modal ──────────────────────────────────
function showDeleteConfirm(id, name) {
  pendingDeleteId = id;
  confirmSub.textContent = `"${name}" will be permanently deleted.`;
  confirmOverlay.classList.add('open');
}

confirmCancel.addEventListener('click', () => {
  confirmOverlay.classList.remove('open');
  pendingDeleteId = null;
});

confirmDelete.addEventListener('click', async () => {
  if (!pendingDeleteId) return;
  try {
    const res = await fetch(`/api/hand-pick/${pendingDeleteId}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Failed to delete.');
    confirmOverlay.classList.remove('open');
    pendingDeleteId = null;
    activeSubject = null;
    await fetchTests();
  } catch (err) {
    console.error(err);
  }
});

// ── Init ──────────────────────────────────────────────────
fetchTests();
