// ============================================================
// DATA: fetched from the API once on page load, then filtered
// client-side as the user makes selections. Replaces the old
// hardcoded SUBJECT_DATA object.
//
// Shape once loaded:
// {
//   subjects:    [{ subjectId, name }],
//   subSubjects: [{ subSubjectId, subjectId, name }],
//   topics:      [{ topicId, subSubjectId, name }],
//   subTopics:   [{ subTopicId, topicId, name }]
// }
// ============================================================

// Frontend and API are served from the same FastAPI app/port
// now (see main.py's StaticFiles mount), so a relative path
// resolves correctly - no separate origin, no CORS involved.
let hierarchyData = null;

async function fetchHierarchy() {
  const response = await fetch("/api/hierarchy");

  if (!response.ok) {
    throw new Error(`Hierarchy request failed: ${response.status}`);
  }

  return response.json();
}

// ------------------------------------------------------------
// Pure filter helpers - each takes a parent ID (or null/"" for
// the top level) and returns the matching child rows. Kept
// separate from the DOM code below so the filtering logic is
// easy to read and reason about on its own.
// ------------------------------------------------------------

function getSubSubjectsFor(subjectId) {
  if (!subjectId) return [];
  return hierarchyData.subSubjects.filter(
    (s) => s.subjectId === Number(subjectId)
  );
}

function getTopicsFor(subSubjectId) {
  if (!subSubjectId) return [];
  return hierarchyData.topics.filter(
    (t) => t.subSubjectId === Number(subSubjectId)
  );
}

function getSubTopicsFor(topicId) {
  if (!topicId) return [];
  return hierarchyData.subTopics.filter(
    (st) => st.topicId === Number(topicId)
  );
}

// ============================================================
// DOM references
// ============================================================

const subjectSelect = document.getElementById("subject");
const subSubjectSelect = document.getElementById("sub-subject");
const topicSelect = document.getElementById("topic");
const subTopicSelect = document.getElementById("sub-topic");
const questionCountInput = document.getElementById("question-count");
const generateBtn = document.getElementById("generate-btn");
const dateEl = document.getElementById("page-date");

// ============================================================
// Rendering helpers
// ============================================================

/**
 * Fills a <select> from a list of { id, name } rows.
 * idKey/nameKey let each level use its own column names
 * (subjectId vs subSubjectId, etc.) without renaming everything
 * to a generic shape first.
 */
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

// Only the subject dropdown needs an explicit loading toggle -
// the dependent dropdowns are already kept disabled by
// fillSelect/resetBelow whenever they have no options, so we
// don't want to blanket re-enable them here once loading ends.
function setSubjectLoading(isLoading) {
  if (!isLoading) return; // fillSelect() sets the correct disabled state once data arrives

  subjectSelect.innerHTML = "";
  const opt = document.createElement("option");
  opt.textContent = "Loading...";
  opt.value = "";
  subjectSelect.appendChild(opt);
  subjectSelect.disabled = true;
}

// ============================================================
// Cascading dropdown wiring
// ============================================================

subjectSelect.addEventListener("change", () => {
  resetBelow(2);
  const subSubjects = getSubSubjectsFor(subjectSelect.value);
  fillSelect(subSubjectSelect, subSubjects, "subSubjectId", "name", "Choose sub subject");
});

subSubjectSelect.addEventListener("change", () => {
  resetBelow(3);
  const topics = getTopicsFor(subSubjectSelect.value);
  fillSelect(topicSelect, topics, "topicId", "name", "Choose topic");
});

topicSelect.addEventListener("change", () => {
  resetBelow(4);
  const subTopics = getSubTopicsFor(topicSelect.value);
  fillSelect(subTopicSelect, subTopics, "subTopicId", "name", "Choose sub topic");
});

// ============================================================
// Generate test button
// ============================================================

generateBtn.addEventListener("click", async () => {
  // Empty dropdowns resolve to "" - convert those to null so the
  // request body matches what GenerateTestRequest on the backend
  // expects (optional fields as null, not empty strings).
  const toIdOrNull = (value) => (value ? Number(value) : null);

  const subjectId = toIdOrNull(subjectSelect.value);
  const questionCount = Number(questionCountInput.value);

  if (!subjectId) {
    alert("Please select a subject to generate a test.");
    return;
  }

  if (!questionCount || questionCount < 1) {
    alert("Please enter a valid number of questions.");
    return;
  }

  const requestBody = {
    subjectId,
    subSubjectId: toIdOrNull(subSubjectSelect.value),
    topicId: toIdOrNull(topicSelect.value),
    subTopicId: toIdOrNull(subTopicSelect.value),
    questionCount,
  };

  if (typeof window.getAdvancedFilters === 'function') {
    Object.assign(requestBody, window.getAdvancedFilters());
  }

  generateBtn.disabled = true;
  generateBtn.textContent = "Generating...";

  try {
    const response = await fetch("/api/generate-test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      throw new Error(`Generate test failed: ${response.status}`);
    }

    const data = await response.json();
    const questions = data.questions;

    if (questions.length === 0) {
      alert("No questions found for this selection. Try a broader topic.");
      return;
    }

    if (questions.length < questionCount) {
      alert(
        `Only ${questions.length} question(s) available for this selection - ` +
        `generating a shorter test.`
      );
    }

    // Navigate to the test page. The test page fetches its own
    // questions from GET /api/tests/{testId} on load, so no
    // sessionStorage hand-off is needed anymore.
    window.location.href = `/tests/${data.testId}?attemptNo=${data.nextAttemptNo}`;
  } catch (err) {
    console.error("Failed to generate test:", err);
    alert("Something went wrong generating the test. Please try again.");
  } finally {
    generateBtn.disabled = false;
    generateBtn.textContent = "Generate test";
  }
});

// ============================================================
// Init
// ============================================================

async function init() {
  setSubjectLoading(true);
  resetBelow(1);

  try {
    hierarchyData = await fetchHierarchy();
    fillSelect(subjectSelect, hierarchyData.subjects, "subjectId", "name", "Choose subject");
  } catch (err) {
    console.error("Failed to load hierarchy:", err);
    fillSelect(subjectSelect, [], "subjectId", "name", "Failed to load subjects");
  } finally {
    setSubjectLoading(false);
  }
}

init();

// Today's date in the header
dateEl.textContent = new Date().toLocaleString("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
  month: "short",
  day: "numeric",
  year: "numeric",
});