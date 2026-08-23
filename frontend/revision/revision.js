let hierarchyData = null;

async function fetchHierarchy() {
  const response = await fetch("/api/hierarchy");
  if (!response.ok) throw new Error("Failed to load hierarchy");
  return response.json();
}

// ------------------------------------------------------------
// DOM references
// ------------------------------------------------------------
const subjectSelect = document.getElementById("subject");
const subSubjectSelect = document.getElementById("sub-subject");
const topicSelect = document.getElementById("topic");
const subTopicSelect = document.getElementById("sub-topic");

const tfButtons = document.querySelectorAll(".tf-btn");
const singleDateWrap = document.getElementById("single-date-wrap");
const startDateWrap = document.getElementById("start-date-wrap");
const endDateWrap = document.getElementById("end-date-wrap");
const singleDateInput = document.getElementById("single-date");
const startDateInput = document.getElementById("start-date");
const endDateInput = document.getElementById("end-date");

const questionCountInput = document.getElementById("question-count");
const practiceBtn = document.getElementById("practice-btn");
const testBtn = document.getElementById("test-btn");

// ------------------------------------------------------------
// Dropdown helpers (same as home.js)
// ------------------------------------------------------------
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

subjectSelect.addEventListener("change", () => {
  if (!hierarchyData) return;  // L-04: guard if hierarchy never loaded
  resetBelow(2);
  const subs = hierarchyData.subSubjects.filter(s => s.subjectId === Number(subjectSelect.value));
  fillSelect(subSubjectSelect, subs, "subSubjectId", "name", "Choose sub subject");
});

subSubjectSelect.addEventListener("change", () => {
  if (!hierarchyData) return;
  resetBelow(3);
  const topics = hierarchyData.topics.filter(t => t.subSubjectId === Number(subSubjectSelect.value));
  fillSelect(topicSelect, topics, "topicId", "name", "Choose topic");
});

topicSelect.addEventListener("change", () => {
  if (!hierarchyData) return;
  resetBelow(4);
  const subtopics = hierarchyData.subTopics.filter(st => st.topicId === Number(topicSelect.value));
  fillSelect(subTopicSelect, subtopics, "subTopicId", "name", "Choose sub topic");
});

// ------------------------------------------------------------
// Timeframe logic
// ------------------------------------------------------------
function setDefaultDate() {
  const today = new Date().toISOString().split('T')[0];
  singleDateInput.value = today;
  endDateInput.value = today;
  
  const lastWeek = new Date();
  lastWeek.setDate(lastWeek.getDate() - 7);
  startDateInput.value = lastWeek.toISOString().split('T')[0];
}

let currentRange = "day";

tfButtons.forEach(btn => {
  btn.addEventListener("click", (e) => {
    tfButtons.forEach(b => b.classList.remove("active"));
    e.target.classList.add("active");
    currentRange = e.target.dataset.range;
    
    if (currentRange === "day") {
      singleDateWrap.style.display = "block";
      startDateWrap.style.display = "none";
      endDateWrap.style.display = "none";
    } else if (currentRange === "custom") {
      singleDateWrap.style.display = "none";
      startDateWrap.style.display = "block";
      endDateWrap.style.display = "block";
    } else {
      // week or month
      singleDateWrap.style.display = "none";
      startDateWrap.style.display = "none";
      endDateWrap.style.display = "none";
    }
  });
});

function getDateRange() {
  const today = new Date();
  let startStr, endStr;
  
  // L-05: validate date strings — empty input means the user didn't fill the date,
  // so return null to trigger the alert guard in generateRevision.
  if (currentRange === "day") {
    if (!singleDateInput.value) return { startDate: null, endDate: null };
    startStr = singleDateInput.value;
    endStr   = singleDateInput.value;
  } else if (currentRange === "week") {
    const weekAgo = new Date();
    weekAgo.setDate(today.getDate() - 7);
    startStr = weekAgo.toISOString().split('T')[0];
    endStr   = today.toISOString().split('T')[0];
  } else if (currentRange === "month") {
    const monthAgo = new Date();
    monthAgo.setMonth(today.getMonth() - 1);
    startStr = monthAgo.toISOString().split('T')[0];
    endStr   = today.toISOString().split('T')[0];
  } else {
    if (!startDateInput.value || !endDateInput.value) return { startDate: null, endDate: null };
    startStr = startDateInput.value;
    endStr   = endDateInput.value;
  }

  // Append time parts so BETWEEN logic works safely in DB
  return {
    startDate: startStr + " 00:00:00",
    endDate:   endStr   + " 23:59:59"
  };
}

// ------------------------------------------------------------
// Submit Logic
// ------------------------------------------------------------
async function generateRevision(isPractice) {
  const { startDate, endDate } = getDateRange();
  
  if (!startDate || !endDate) {
    alert("Please ensure dates are selected.");
    return;
  }

  const payload = {
    subjectId: subjectSelect.value ? Number(subjectSelect.value) : null,
    subSubjectId: subSubjectSelect.value ? Number(subSubjectSelect.value) : null,
    topicId: topicSelect.value ? Number(topicSelect.value) : null,
    subTopicId: subTopicSelect.value ? Number(subTopicSelect.value) : null,
    startDate: startDate,
    endDate: endDate,
    questionCount: Number(questionCountInput.value) || 10
  };

  practiceBtn.disabled = true;
  testBtn.disabled = true;
  
  const originalText = isPractice ? practiceBtn.textContent : testBtn.textContent;
  if (isPractice) practiceBtn.textContent = "Generating...";
  else testBtn.textContent = "Generating...";

  try {
    const res = await fetch("/api/generate-revision-test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errData = await res.json();
      throw new Error(errData.detail || "Failed to generate revision test");
    }

    const data = await res.json();
    if (!data.questions || data.questions.length === 0) {
      alert("No attempted questions found in this time frame for the selected criteria.");
      return;
    }

    let url = `/tests/${data.testId}`;
    if (isPractice) {
      sessionStorage.setItem("revisionPracticePayload", JSON.stringify(payload));
      url += "?practice=true";
    } else {
      url += "?attemptNo=1";
    }
    
    window.location.href = url;
  } catch (err) {
    console.error(err);
    alert(err.message);
  } finally {
    practiceBtn.disabled = false;
    testBtn.disabled = false;
    if (isPractice) practiceBtn.textContent = originalText;
    else testBtn.textContent = originalText;
  }
}

practiceBtn.addEventListener("click", () => generateRevision(true));
testBtn.addEventListener("click", () => generateRevision(false));

// ------------------------------------------------------------
// Init
// ------------------------------------------------------------
async function init() {
  subjectSelect.innerHTML = "<option>Loading...</option>";
  subjectSelect.disabled = true;
  resetBelow(1);
  setDefaultDate();

  try {
    hierarchyData = await fetchHierarchy();
    fillSelect(subjectSelect, hierarchyData.subjects, "subjectId", "name", "Choose subject");
  } catch (err) {
    console.error(err);
    // L-13: re-enable the select so the user isn't permanently locked out;
    // show a meaningful error message instead of staying disabled forever.
    subjectSelect.innerHTML = "<option value=''>Error loading subjects — please refresh</option>";
    subjectSelect.disabled = false;
  }
}

init();
