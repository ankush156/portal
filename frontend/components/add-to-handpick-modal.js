/**
 * add-to-handpick-modal.js
 * Global self-contained modal for adding a question to a Hand Pick test.
 *
 * Usage:
 *   1. Include this script and add-to-handpick-modal.css on any page.
 *   2. Call: HandPickModal.init()  — injects the modal HTML into <body>.
 *   3. Call: HandPickModal.open(questionId)  — opens the modal for a question.
 *   4. Add a "+" button wherever questions are shown and call HandPickModal.open(questionId).
 */

const HandPickModal = (() => {

  let allUserTests = [];
  let currentQuestionId = null;

  // ── Inject modal HTML ──────────────────────────────────
  function injectHTML() {
    if (document.getElementById('hp-modal')) return; // already injected

    const html = `
      <div id="hp-modal-overlay"></div>
      <div id="hp-modal">
        <div class="hp-modal-header">
          <span class="hp-modal-title">&#9997;&#43; Add to Hand Pick Test</span>
          <button class="hp-modal-close" id="hp-modal-close">&times;</button>
        </div>
        <div class="hp-modal-body">
          <div class="hp-field">
            <label>Test Name</label>
            <input type="text" id="hp-test" placeholder="Select or type a test name" list="hp-test-list" />
            <datalist id="hp-test-list"></datalist>
          </div>
          <div class="hp-field">
            <label>Subject</label>
            <input type="text" id="hp-subject" placeholder="e.g. English" list="hp-subject-list" />
            <datalist id="hp-subject-list"></datalist>
          </div>
          <div class="hp-field">
            <label>Category</label>
            <input type="text" id="hp-category" placeholder="e.g. Idioms & Phrases" list="hp-category-list" />
            <datalist id="hp-category-list"></datalist>
          </div>
          <div class="hp-error" id="hp-error"></div>
          <div class="hp-success" id="hp-success"></div>
        </div>
        <div class="hp-modal-footer">
          <div></div>
          <div style="display:flex; gap:8px;">
            <button class="hp-btn-cancel" id="hp-btn-cancel">Cancel</button>
            <button class="hp-btn-add-confirm" id="hp-btn-add-confirm">Add</button>
          </div>
        </div>
      </div>
    `;

    const wrapper = document.createElement('div');
    wrapper.innerHTML = html;
    document.body.appendChild(wrapper);

    // Wire events
    document.getElementById('hp-modal-close').addEventListener('click', close);
    document.getElementById('hp-btn-cancel').addEventListener('click', close);
    document.getElementById('hp-modal-overlay').addEventListener('click', close);
    document.getElementById('hp-subject').addEventListener('input', onSubjectChange);
    document.getElementById('hp-category').addEventListener('input', onCategoryChange);
    document.getElementById('hp-test').addEventListener('input', onTestChange);
    document.getElementById('hp-btn-add-confirm').addEventListener('click', onConfirm);
  }

  let globalSubjects = [];
  let globalCategories = [];

  // ── Load user tests ────────────────────────────────────
  async function loadTests() {
    try {
      const [hpRes, hierRes] = await Promise.all([
        fetch('/api/hand-pick'),
        fetch('/api/hierarchy')
      ]);
      
      if (hpRes.ok) {
        const data = await hpRes.json();
        allUserTests = data.custom_tests || [];
        globalCategories = data.categories || [];
      }
      if (hierRes.ok) {
        const hierData = await hierRes.json();
        globalSubjects = (hierData.subjects || []).map(s => s.name);
      }
    } catch (err) {
      console.warn('HandPickModal: failed to load data', err);
    }
  }

  // ── Open ───────────────────────────────────────────────
  async function open(questionId) {
    currentQuestionId = questionId;

    // Reset UI
    document.getElementById('hp-error').textContent   = '';
    document.getElementById('hp-success').textContent = '';
    const addBtn = document.getElementById('hp-btn-add-confirm');
    addBtn.disabled = true;

    // Open the modal immediately using whatever data is cached
    document.getElementById('hp-modal-overlay').classList.add('open');
    document.getElementById('hp-modal').classList.add('open');

    // If this is the very first open, wait for data before rendering
    if (allUserTests.length === 0 && globalSubjects.length === 0) {
      await loadTests();
    } else {
      // Already have cached data — show it instantly, then refresh silently in background
      loadTests(); // fire-and-forget, will update datalists once done
    }

    // Reset fields
    document.getElementById('hp-subject').value  = '';
    document.getElementById('hp-category').value = '';
    document.getElementById('hp-test').value     = '';

    // Populate full lists from current cache
    populateDatalist('hp-subject-list',  globalSubjects);
    populateDatalist('hp-category-list', globalCategories);
    populateDatalist('hp-test-list',     allUserTests.map(t => t.name));
  }

  function populateDatalist(id, items) {
    const dl = document.getElementById(id);
    dl.innerHTML = '';
    [...new Set(items)].forEach(item => {
      const opt = document.createElement('option');
      opt.value = item;
      dl.appendChild(opt);
    });
  }

  // ── Close ──────────────────────────────────────────────
  function close() {
    document.getElementById('hp-modal-overlay').classList.remove('open');
    document.getElementById('hp-modal').classList.remove('open');
    currentQuestionId = null;
  }

  // ── Helpers ────────────────────────────────────────────
  // Returns true only if value is a non-empty exact match against knownValues (case-insensitive)
  function isExactMatch(value, knownValues) {
    if (!value) return false;
    const lower = value.toLowerCase();
    return knownValues.some(v => v.toLowerCase() === lower);
  }

  // ── Dropdown cascade ───────────────────────────────────
  function onSubjectChange() {
    const subject = document.getElementById('hp-subject').value.trim();
    checkEnableAddBtn();

    // Only filter when the user has typed/selected a value that exactly matches a known subject
    // Avoids emptying the list mid-typing
    if (isExactMatch(subject, globalSubjects)) {
      const matchedTests = allUserTests.filter(t => t.subject_name.toLowerCase() === subject.toLowerCase());
      populateDatalist('hp-category-list', matchedTests.map(t => t.category));
      populateDatalist('hp-test-list',     matchedTests.map(t => t.name));
    } else {
      // Partial/unknown value — show full unfiltered lists
      populateDatalist('hp-category-list', globalCategories);
      populateDatalist('hp-test-list',     allUserTests.map(t => t.name));
    }
  }

  function onCategoryChange() {
    const category = document.getElementById('hp-category').value.trim();
    const subject  = document.getElementById('hp-subject').value.trim();
    checkEnableAddBtn();

    let matchedTests = allUserTests;

    // Only narrow by subject if it's an exact known subject
    if (isExactMatch(subject, globalSubjects)) {
      matchedTests = matchedTests.filter(t => t.subject_name.toLowerCase() === subject.toLowerCase());
    }

    // Only narrow by category if it's an exact known category
    if (isExactMatch(category, globalCategories)) {
      matchedTests = matchedTests.filter(t => t.category.toLowerCase() === category.toLowerCase());
    }

    populateDatalist('hp-test-list', matchedTests.map(t => t.name));
  }

  function onTestChange() {
    const testName = document.getElementById('hp-test').value.trim();
    checkEnableAddBtn();

    // Auto-fill subject and category only when test name is an exact match
    const testNames = allUserTests.map(t => t.name);
    if (isExactMatch(testName, testNames)) {
      const matched = allUserTests.find(t => t.name.toLowerCase() === testName.toLowerCase());
      if (matched) {
        document.getElementById('hp-subject').value  = matched.subject_name;
        document.getElementById('hp-category').value = matched.category;
      }
    }
  }

  function checkEnableAddBtn() {
    const testName = document.getElementById('hp-test').value.trim();
    document.getElementById('hp-btn-add-confirm').disabled = !testName;
  }

  // ── Submit ─────────────────────────────────────────────
  async function onConfirm() {
    const testName = document.getElementById('hp-test').value.trim();
    const subject  = document.getElementById('hp-subject').value.trim();
    const category = document.getElementById('hp-category').value.trim();

    if (!testName || !currentQuestionId) return;

    // Find the matching existing test (case-insensitive, subject/category as optional filters)
    const existing = allUserTests.find(t =>
      t.name.toLowerCase() === testName.toLowerCase() &&
      (!subject  || t.subject_name.toLowerCase() === subject.toLowerCase()) &&
      (!category || t.category.toLowerCase()     === category.toLowerCase())
    );

    if (!existing) {
      document.getElementById('hp-error').textContent =
        'No matching test found. Please create the test from the Hand Pick dashboard first.';
      return;
    }

    const addBtn = document.getElementById('hp-btn-add-confirm');
    addBtn.disabled = true;
    document.getElementById('hp-error').textContent   = '';
    document.getElementById('hp-success').textContent = '';

    try {
      const res = await fetch(`/api/hand-pick/${existing.custom_mock_test_id}/add-question`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question_id: currentQuestionId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to add question.');

      if (data.success === false) {
        // Question already exists — show as an info/error, NOT a success
        document.getElementById('hp-error').textContent = '⚠ This question is already in that test.';
        addBtn.disabled = false;
      } else {
        document.getElementById('hp-success').textContent = '✓ Added successfully!';
        const testEntry = allUserTests.find(t => t.custom_mock_test_id === existing.custom_mock_test_id);
        if (testEntry) testEntry.total_questions++;
        setTimeout(close, 1200);
      }
    } catch (err) {
      document.getElementById('hp-error').textContent = err.message;
      addBtn.disabled = false;
    }
  }

  // ── init ───────────────────────────────────────────────
  async function init() {
    injectHTML();
    await loadTests();
  }

  return { init, open, close, reload: loadTests };
})();
