let hierarchyData = null;

async function fetchHierarchy() {
  const response = await fetch("/api/hierarchy");
  if (!response.ok) throw new Error("Failed to load hierarchy");
  return response.json();
}

const subjectSelect = document.getElementById("subject");
const subSubjectSelect = document.getElementById("sub-subject");
const topicSelect = document.getElementById("topic");
const subTopicSelect = document.getElementById("sub-topic");
const startBtn = document.getElementById("start-practice-btn");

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
  resetBelow(2);
  const subs = hierarchyData.subSubjects.filter(s => s.subjectId === Number(subjectSelect.value));
  fillSelect(subSubjectSelect, subs, "subSubjectId", "name", "Choose sub subject");
});

subSubjectSelect.addEventListener("change", () => {
  resetBelow(3);
  const topics = hierarchyData.topics.filter(t => t.subSubjectId === Number(subSubjectSelect.value));
  fillSelect(topicSelect, topics, "topicId", "name", "Choose topic");
});

topicSelect.addEventListener("change", () => {
  resetBelow(4);
  const subtopics = hierarchyData.subTopics.filter(st => st.topicId === Number(topicSelect.value));
  fillSelect(subTopicSelect, subtopics, "subTopicId", "name", "Choose sub topic");
});

startBtn.addEventListener("click", async () => {
  if (!subjectSelect.value && !subSubjectSelect.value && !topicSelect.value && !subTopicSelect.value) {
    alert("Please select at least one level from the hierarchy.");
    return;
  }

  const payload = {
    subjectId: subjectSelect.value ? Number(subjectSelect.value) : null,
    subSubjectId: subSubjectSelect.value ? Number(subSubjectSelect.value) : null,
    topicId: topicSelect.value ? Number(topicSelect.value) : null,
    subTopicId: subTopicSelect.value ? Number(subTopicSelect.value) : null,
  };

  startBtn.disabled = true;
  startBtn.textContent = "Generating...";

  try {
    const res = await fetch("/api/practice/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.detail || "Failed to generate practice session");
    }

    const data = await res.json();
    if (!data.questions || data.questions.length === 0) {
      alert("No questions found for this selection.");
      return;
    }

    sessionStorage.setItem("practiceQuestions", JSON.stringify(data.questions));
    window.location.href = `/practice/session/${data.sessionId}`;
  } catch (err) {
    console.error(err);
    alert(err.message);
  } finally {
    startBtn.disabled = false;
    startBtn.textContent = "Start Practice (25 Qs)";
  }
});

async function fetchRecentSessions() {
  const tbody = document.getElementById("recent-sessions-body");
  try {
    const res = await fetch("/api/practice/sessions");
    if (!res.ok) throw new Error("Failed to load sessions");
    const data = await res.json();
    
    if (data.sessions.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="padding: 16px; text-align: center; color: #718096;">No recent practice sessions found.</td></tr>';
      return;
    }

    tbody.innerHTML = "";
    data.sessions.forEach(session => {
      const tr = document.createElement("tr");
      tr.style.borderBottom = "1px solid #e2e8f0";

      let dateStr = "Unknown Date";
      if (session.startedAt) {
        const d = new Date(session.startedAt);
        dateStr = d.toLocaleString([], { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute:'2-digit' });
      }

      const subject = session.subjectName || "Mixed / Custom";
      const acc = session.totalQuestions > 0 && session.correctCount !== null 
        ? Math.round((session.correctCount / session.totalQuestions) * 100) + "%" 
        : "-";
        
      let timeStr = "-";
      if (session.totalTimeSeconds) {
        const m = Math.floor(session.totalTimeSeconds / 60);
        const s = session.totalTimeSeconds % 60;
        timeStr = m > 0 ? `${m}m ${s}s` : `${s}s`;
      }

      tr.innerHTML = `
        <td style="padding: 12px 16px;">${dateStr}</td>
        <td style="padding: 12px 16px;">${subject}</td>
        <td style="padding: 12px 16px;">${session.totalQuestions}</td>
        <td style="padding: 12px 16px; color: #0a7732; font-weight: 500;">${session.correctCount !== null ? session.correctCount : '-'}</td>
        <td style="padding: 12px 16px; color: #4a5568;">${timeStr}</td>
        <td style="padding: 12px 16px;">
          <span style="display:inline-block; padding: 2px 8px; border-radius: 999px; background: #e6ffed; color: #0a7732; font-size: 12px; font-weight: 600;">
            ${acc}
          </span>
        </td>
        <td style="padding: 12px 16px;">
          <a href="/practice/session/${session.sessionId}?mode=analysis" style="color: #3182ce; text-decoration: none; font-weight: 500;">Review</a>
        </td>
      `;
      tbody.appendChild(tr);
    });
  } catch (err) {
    console.error(err);
    tbody.innerHTML = '<tr><td colspan="5" style="padding: 16px; text-align: center; color: #e53e3e;">Failed to load sessions.</td></tr>';
  }
}

async function init() {
  subjectSelect.innerHTML = "<option>Loading...</option>";
  subjectSelect.disabled = true;
  resetBelow(1);

  try {
    hierarchyData = await fetchHierarchy();
    fillSelect(subjectSelect, hierarchyData.subjects, "subjectId", "name", "Choose subject");
  } catch (err) {
    console.error(err);
    subjectSelect.innerHTML = "<option>Error loading subjects</option>";
  }

  fetchRecentSessions();
}

init();
