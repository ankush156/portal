let hierarchyData = null;

// Theme sync
const revThemeToggle = document.getElementById("rev-theme-toggle");
const revThemeIcon = document.getElementById("rev-theme-icon");
const revThemeLabel = document.getElementById("rev-theme-label");

function syncThemeUI() {
  const isDark = document.body.classList.contains("dark");
  if (revThemeIcon) revThemeIcon.innerHTML = isDark ? "&#9728;&#65039;" : "&#127769;";
  if (revThemeLabel) revThemeLabel.textContent = isDark ? "Light Mode" : "Dark Mode";
}

if (localStorage.getItem("portal_theme") === "dark") {
  document.body.classList.add("dark");
}
syncThemeUI();

if (revThemeToggle) {
  revThemeToggle.addEventListener("click", () => {
    document.body.classList.toggle("dark");
    localStorage.setItem("portal_theme", document.body.classList.contains("dark") ? "dark" : "light");
    syncThemeUI();
  });
}

async function fetchHierarchy() {
  const response = await fetch("/api/hierarchy");
  if (!response.ok) throw new Error("Failed to load hierarchy");
  return response.json();
}

const subjectSelect = document.getElementById("subject");
const subSubjectSelect = document.getElementById("sub-subject");
const topicSelect = document.getElementById("topic");
const subTopicSelect = document.getElementById("sub-topic");

const tfButtons = document.querySelectorAll(".tf-btn");
const focusButtons = document.querySelectorAll(".focus-btn");
const countPresets = document.querySelectorAll(".count-preset");

const singleDateWrap = document.getElementById("single-date-wrap");
const startDateWrap = document.getElementById("start-date-wrap");
const endDateWrap = document.getElementById("end-date-wrap");
const dateToSep = document.getElementById("date-to-sep");
const singleDateInput = document.getElementById("single-date");
const startDateInput = document.getElementById("start-date");
const endDateInput = document.getElementById("end-date");

const questionCountInput = document.getElementById("question-count");
const practiceBtn = document.getElementById("practice-btn");
const testBtn = document.getElementById("test-btn");

const statMistakesEl = document.getElementById("stat-mistakes");
const statWatchoutEl = document.getElementById("stat-watchout");
const statReadyEl = document.getElementById("stat-ready");
const matchBadgeEl = document.getElementById("rev-match-badge");
const mistakeQueueEl = document.getElementById("mistake-queue-list");

let currentRange = "day";
let currentFocus = "mistakes_first";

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
  if (level <= 2) fillSelect(subSubjectSelect, [], "subSubjectId", "name", "All Sub subjects");
  if (level <= 3) fillSelect(topicSelect, [], "topicId", "name", "All Topics");
  if (level <= 4) fillSelect(subTopicSelect, [], "subTopicId", "name", "All Sub topics");
}

subjectSelect.addEventListener("change", () => {
  if (!hierarchyData) return;
  resetBelow(2);
  const subs = hierarchyData.subSubjects.filter(s => s.subjectId === Number(subjectSelect.value));
  fillSelect(subSubjectSelect, subs, "subSubjectId", "name", "All Sub subjects");
  refreshSummary();
});

subSubjectSelect.addEventListener("change", () => {
  if (!hierarchyData) return;
  resetBelow(3);
  const topics = hierarchyData.topics.filter(t => t.subSubjectId === Number(subSubjectSelect.value));
  fillSelect(topicSelect, topics, "topicId", "name", "All Topics");
  refreshSummary();
});

topicSelect.addEventListener("change", () => {
  if (!hierarchyData) return;
  resetBelow(4);
  const subtopics = hierarchyData.subTopics.filter(st => st.topicId === Number(topicSelect.value));
  fillSelect(subTopicSelect, subtopics, "subTopicId", "name", "All Sub topics");
  refreshSummary();
});

subTopicSelect.addEventListener("change", refreshSummary);

function setDefaultDate() {
  const today = new Date().toISOString().split("T")[0];
  singleDateInput.value = today;
  endDateInput.value = today;

  const lastWeek = new Date();
  lastWeek.setDate(lastWeek.getDate() - 7);
  startDateInput.value = lastWeek.toISOString().split("T")[0];
}

tfButtons.forEach(btn => {
  btn.addEventListener("click", () => {
    tfButtons.forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    currentRange = btn.dataset.range;

    if (currentRange === "day") {
      singleDateWrap.style.display = "block";
      startDateWrap.style.display = "none";
      endDateWrap.style.display = "none";
      dateToSep.style.display = "none";
    } else if (currentRange === "custom") {
      singleDateWrap.style.display = "none";
      startDateWrap.style.display = "block";
      endDateWrap.style.display = "block";
      dateToSep.style.display = "inline";
    } else {
      singleDateWrap.style.display = "none";
      startDateWrap.style.display = "none";
      endDateWrap.style.display = "none";
      dateToSep.style.display = "none";
    }
    refreshSummary();
  });
});

focusButtons.forEach(btn => {
  btn.addEventListener("click", () => {
    focusButtons.forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    currentFocus = btn.dataset.focus;
    refreshSummary();
  });
});

countPresets.forEach(btn => {
  btn.addEventListener("click", () => {
    countPresets.forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    questionCountInput.value = btn.dataset.cnt;
  });
});

singleDateInput.addEventListener("change", refreshSummary);
startDateInput.addEventListener("change", refreshSummary);
endDateInput.addEventListener("change", refreshSummary);

function getDateRange() {
  const today = new Date();
  let startStr, endStr;

  if (currentRange === "day") {
    if (!singleDateInput.value) return { startDate: null, endDate: null };
    startStr = singleDateInput.value;
    endStr = singleDateInput.value;
  } else if (currentRange === "week") {
    const weekAgo = new Date();
    weekAgo.setDate(today.getDate() - 7);
    startStr = weekAgo.toISOString().split("T")[0];
    endStr = today.toISOString().split("T")[0];
  } else if (currentRange === "month") {
    const monthAgo = new Date();
    monthAgo.setMonth(today.getMonth() - 1);
    startStr = monthAgo.toISOString().split("T")[0];
    endStr = today.toISOString().split("T")[0];
  } else {
    if (!startDateInput.value || !endDateInput.value) return { startDate: null, endDate: null };
    startStr = startDateInput.value;
    endStr = endDateInput.value;
  }

  return {
    startDate: startStr + " 00:00:00",
    endDate: endStr + " 23:59:59",
  };
}

async function refreshSummary() {
  const { startDate, endDate } = getDateRange();
  if (!startDate || !endDate) return;

  const params = new URLSearchParams({
    start_date: startDate,
    end_date: endDate,
    focus_mode: currentFocus,
  });
  if (subjectSelect.value) params.set("subject_id", subjectSelect.value);
  if (subSubjectSelect.value) params.set("sub_subject_id", subSubjectSelect.value);
  if (topicSelect.value) params.set("topic_id", topicSelect.value);
  if (subTopicSelect.value) params.set("sub_topic_id", subTopicSelect.value);

  try {
    const res = await fetch(`/api/revision/summary?${params.toString()}`);
    if (!res.ok) return;
    const data = await res.json();

    statMistakesEl.textContent = data.mistakes_pending ?? 0;
    statWatchoutEl.textContent = data.watch_out_count ?? 0;
    statReadyEl.textContent = data.ready_count ?? 0;

    const ready = data.ready_count ?? 0;
    matchBadgeEl.textContent = `${ready} question${ready === 1 ? "" : "s"} matched in selected range`;

    renderMistakeQueue(data.top_mistake_topics || []);
  } catch (_) {}
}

function renderMistakeQueue(topics) {
  if (!mistakeQueueEl) return;
  if (!topics.length) {
    mistakeQueueEl.innerHTML = '<div style="font-size:12px;color:var(--muted);">No past mistakes recorded yet.</div>';
    return;
  }

  mistakeQueueEl.innerHTML = topics
    .map(
      (t) => `
      <div class="mq-item">
        <div>
          <div class="mq-title">${t.topic_name} &bull; ${t.subject_name}</div>
          <div class="mq-sub">${t.mistake_count} mistake${t.mistake_count === 1 ? "" : "s"} &bull; ${t.accuracy}% accuracy</div>
        </div>
        <button class="revise-mini-btn" type="button"
          data-subj="${t.subject_id}"
          data-sub="${t.sub_subject_id}"
          data-topic="${t.topic_id}">Revise</button>
      </div>
    `
    )
    .join("");

  mistakeQueueEl.querySelectorAll(".revise-mini-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!hierarchyData) return;
      const subjId = btn.dataset.subj;
      const subId = btn.dataset.sub;
      const topicId = btn.dataset.topic;

      subjectSelect.value = subjId;
      resetBelow(2);
      const subs = hierarchyData.subSubjects.filter(s => s.subjectId === Number(subjId));
      fillSelect(subSubjectSelect, subs, "subSubjectId", "name", "All Sub subjects");
      subSubjectSelect.value = subId;

      resetBelow(3);
      const topicsList = hierarchyData.topics.filter(t => t.subSubjectId === Number(subId));
      fillSelect(topicSelect, topicsList, "topicId", "name", "All Topics");
      topicSelect.value = topicId;

      // Switch to This Month so there's a wide enough window for that topic's mistakes
      tfButtons.forEach(b => b.classList.toggle("active", b.dataset.range === "month"));
      currentRange = "month";
      singleDateWrap.style.display = "none";
      startDateWrap.style.display = "none";
      endDateWrap.style.display = "none";
      dateToSep.style.display = "none";

      await refreshSummary();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });
}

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
    questionCount: Number(questionCountInput.value) || 10,
    focusMode: currentFocus,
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
      body: JSON.stringify(payload),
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

async function init() {
  subjectSelect.innerHTML = "<option>Loading...</option>";
  subjectSelect.disabled = true;
  resetBelow(1);
  setDefaultDate();

  try {
    hierarchyData = await fetchHierarchy();
    fillSelect(subjectSelect, hierarchyData.subjects, "subjectId", "name", "All Subjects");
  } catch (err) {
    console.error(err);
    subjectSelect.innerHTML = "<option value=''>Error loading subjects — please refresh</option>";
    subjectSelect.disabled = false;
  }

  refreshSummary();
}

init();
