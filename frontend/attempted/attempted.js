document.addEventListener("DOMContentLoaded", () => {
  const container = document.getElementById("attempts-container");
  let currentOffset = 0;
  let currentLimit = 10;
  let isFetching = false;
  let hasMore = true;

  let trigger = document.getElementById("infinite-scroll-trigger");
  if (!trigger) {
    trigger = document.createElement("div");
    trigger.id = "infinite-scroll-trigger";
    trigger.style = "height: 20px; width: 100%;";
    container.parentNode.appendChild(trigger);
  }

  let loadingMoreState = document.getElementById("loading-more-state");
  if (!loadingMoreState) {
    loadingMoreState = document.createElement("div");
    loadingMoreState.id = "loading-more-state";
    loadingMoreState.className = "loading-state";
    loadingMoreState.style = "display: none; padding: 20px;";
    loadingMoreState.textContent = "Loading more...";
    container.parentNode.appendChild(loadingMoreState);
  }

  async function fetchAttempts(offset, limit) {
    if (isFetching || !hasMore) return;
    isFetching = true;
    
    if (offset > 0) {
      loadingMoreState.style.display = "block";
    }

    try {
      const actualLimit = offset === 0 ? 10 : 7;
      const res = await fetch(`/api/user/attempts?offset=${offset}&limit=${actualLimit}`);
      if (!res.ok) {
        throw new Error(`Failed to load attempts: ${res.status}`);
      }
      
      const data = await res.json();
      
      if (data.attempts.length < actualLimit) {
        hasMore = false;
      }
      
      if (offset === 0) {
        container.innerHTML = "";
      }
      
      renderAttempts(data.attempts, offset === 0);
      
      currentOffset += data.attempts.length;
      
    } catch (error) {
      console.error(error);
      if (offset === 0) {
        container.innerHTML = `<div class="loading-state">Failed to load attempts. Please try again later.</div>`;
      }
    } finally {
      isFetching = false;
      loadingMoreState.style.display = "none";
    }
  }

  // Intersection Observer for Infinite Scroll
  const observer = new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting && hasMore && !isFetching) {
      fetchAttempts(currentOffset, 10);
    }
  }, { rootMargin: '100px' });
  
  if (trigger) {
    observer.observe(trigger);
  }

  function renderAttempts(attempts, isFirstLoad) {
    if (isFirstLoad && (!attempts || attempts.length === 0)) {
      container.innerHTML = `<div class="loading-state">No attempted tests found.</div>`;
      return;
    }


    attempts.forEach(attempt => {
      // Build title
      let title = "Practice Test";
      if (attempt.mockName) {
        title = attempt.mockName;
      } else {
        let titleParts = [];
        if (attempt.subjectName) titleParts.push(attempt.subjectName);
        if (attempt.subSubjectName) titleParts.push(attempt.subSubjectName);
        if (attempt.topicName) titleParts.push(`(${attempt.topicName})`);
        if (titleParts.length > 0) title = titleParts.join(" - ");
      }

      // Calculate if it's a good performance (e.g. > 70% accuracy)
      const isGood = attempt.accuracy >= 70;
      const indicatorClass = isGood ? 'good' : 'bad';
      const bgClass = isGood ? 'bg-good' : 'bg-bad';
      const statColor = isGood ? 'good' : 'bad';

      const dateObj = new Date(attempt.startedAt);
      const dateStr = dateObj.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      
      const maxMarks = attempt.totalQuestions * 2; // Assuming 2 marks per question
      
      // Calculate fill percentage based on score (clamped between 0 and 100)
      const fillPct = Math.min(100, Math.max(0, (attempt.score / maxMarks) * 100));
      const fillStyle = `--fill-pct: ${fillPct}%;`;

      // We don't have actual rank, so we mock it as -/-, but we show the real score
      const rankStr = `--/-- Rank`;

      const cardHTML = `
        <div class="attempt-card">
          <div class="card-main ${bgClass}" style="${fillStyle}">
            <div class="card-indicator ${indicatorClass}"></div>
            <div class="card-info-wrapper">
              <div class="card-info">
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
              <a href="/tests/${attempt.testId}" class="green-link" onclick="return confirm('Are you sure you want to start a new reattempt for this test?');">Reattempt &rarr;</a>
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

  fetchAttempts(currentOffset, currentLimit);
});
