document.addEventListener("DOMContentLoaded", () => {
  const container = document.getElementById("attempts-container");
  
  async function fetchAttempts() {
    try {
      const res = await fetch("/api/user/attempts");
      if (!res.ok) {
        throw new Error(`Failed to load attempts: ${res.status}`);
      }
      
      const data = await res.json();
      renderAttempts(data.attempts);
    } catch (error) {
      console.error(error);
      container.innerHTML = `<div class="loading-state">Failed to load attempts. Please try again later.</div>`;
    }
  }

  function renderAttempts(attempts) {
    if (!attempts || attempts.length === 0) {
      container.innerHTML = `<div class="loading-state">No attempted tests found.</div>`;
      return;
    }

    container.innerHTML = "";

    attempts.forEach(attempt => {
      // Build title
      let titleParts = [];
      if (attempt.subjectName) titleParts.push(attempt.subjectName);
      if (attempt.subSubjectName) titleParts.push(attempt.subSubjectName);
      if (attempt.topicName) titleParts.push(`(${attempt.topicName})`);
      
      let title = titleParts.join(" - ") || "Practice Test";

      // Calculate if it's a good performance (e.g. > 70% accuracy)
      const isGood = attempt.accuracy >= 70;
      const indicatorClass = isGood ? 'good' : 'bad';
      const bgClass = isGood ? 'bg-good' : 'bg-bad';
      const statColor = isGood ? 'good' : 'bad';

      const dateObj = new Date(attempt.startedAt);
      const dateStr = dateObj.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      
      const maxMarks = attempt.totalQuestions * 2; // Assuming 2 marks per question
      
      // We don't have actual rank, so we mock it as -/-, but we show the real score
      const rankStr = `--/-- Rank`;

      const cardHTML = `
        <div class="attempt-card">
          <div class="card-main">
            <div class="card-indicator ${indicatorClass}"></div>
            <div class="card-info-wrapper">
              <div class="card-info ${bgClass}">
                <div class="card-title">${title}</div>
                <div class="card-stats">
                  <span class="stat-item ${statColor}">🏆 ${rankStr}</span>
                  <span class="stat-item ${statColor}">📄 ${attempt.score}/${maxMarks} Marks</span>
                </div>
              </div>
              <div class="card-actions">
                <button class="action-btn" onclick="window.location.href='/tests/${attempt.testId}?mode=analysis&attemptId=${attempt.attemptId}'">Solution</button>
                <button class="action-btn" onclick="window.location.href='/analysis/${attempt.attemptId}'">Analysis</button>
              </div>
            </div>
          </div>
          <div class="card-footer">
            <div class="footer-left">
              Attempted on ${dateStr} 
              <a href="/tests/${attempt.testId}" class="green-link">Reattempt &rarr;</a>
            </div>
            <div class="footer-right">
              <a href="#" class="green-link">&lt; Share</a>
            </div>
          </div>
        </div>
      `;
      
      container.insertAdjacentHTML("beforeend", cardHTML);
    });
  }

  fetchAttempts();
});
