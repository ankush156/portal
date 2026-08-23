document.addEventListener("DOMContentLoaded", () => {
  const container = document.getElementById("attempts-container");
  let currentOffset = 0;
  let isFetching = false;
  let hasMore = true;

  /** Escape HTML special chars to prevent XSS. */
  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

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
      const FIRST_LIMIT = 10;
      const MORE_LIMIT  = 7;
      const actualLimit = offset === 0 ? FIRST_LIMIT : MORE_LIMIT;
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
      // Build title from server data — escape before injection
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

      const isGood = attempt.accuracy >= 70;
      const indicatorClass = isGood ? 'good' : 'bad';
      const bgClass        = isGood ? 'bg-good' : 'bg-bad';
      const statColor      = isGood ? 'good' : 'bad';

      const dateObj = new Date(attempt.startedAt);
      const dateStr = dateObj.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const maxMarks = attempt.totalQuestions * 2;
      const fillPct  = Math.min(100, Math.max(0, (attempt.score / maxMarks) * 100));

      // Build card using DOM API so user-data never touches innerHTML
      const card = document.createElement('div');
      card.className = 'attempt-card';

      const main = document.createElement('div');
      main.className = `card-main ${bgClass}`;
      main.style.cssText = `--fill-pct: ${fillPct}%;`;

      const indicator = document.createElement('div');
      indicator.className = `card-indicator ${indicatorClass}`;

      const infoWrapper = document.createElement('div');
      infoWrapper.className = 'card-info-wrapper';

      const info = document.createElement('div');
      info.className = 'card-info';

      const titleEl = document.createElement('div');
      titleEl.className = 'card-title';
      titleEl.textContent = title;  // safe: textContent, not innerHTML

      const stats = document.createElement('div');
      stats.className = 'card-stats';
      stats.innerHTML = `
        <span class="stat-item ${statColor}">🏆 --/-- Rank</span>
        <span class="stat-item ${statColor}">📄 ${escapeHtml(attempt.score)}/${escapeHtml(maxMarks)} Marks</span>
      `;

      info.appendChild(titleEl);
      info.appendChild(stats);

      const actions = document.createElement('div');
      actions.className = 'card-actions';

      const solBtn = document.createElement('button');
      solBtn.className = 'action-btn';
      solBtn.textContent = 'Solution';
      solBtn.addEventListener('click', () => {
        window.location.href = `/tests/${attempt.testId}?mode=analysis&attemptId=${attempt.attemptId}`;
      });

      const anaBtn = document.createElement('button');
      anaBtn.className = 'action-btn';
      anaBtn.textContent = 'Analysis';
      anaBtn.addEventListener('click', () => {
        window.location.href = `/analysis/${attempt.attemptId}`;
      });

      actions.appendChild(solBtn);
      actions.appendChild(anaBtn);
      infoWrapper.appendChild(info);
      infoWrapper.appendChild(actions);
      main.appendChild(indicator);
      main.appendChild(infoWrapper);

      const footer = document.createElement('div');
      footer.className = 'card-footer';

      const footerLeft = document.createElement('div');
      footerLeft.className = 'footer-left';
      footerLeft.textContent = `Attempted on ${dateStr} `;

      const reAttemptLink = document.createElement('a');
      reAttemptLink.className = 'green-link';
      reAttemptLink.href = `/tests/${attempt.testId}`;
      reAttemptLink.textContent = 'Reattempt →';
      reAttemptLink.addEventListener('click', e => {
        if (!confirm('Are you sure you want to start a new reattempt for this test?')) e.preventDefault();
      });
      footerLeft.appendChild(reAttemptLink);

      const footerRight = document.createElement('div');
      footerRight.className = 'footer-right';
      footerRight.innerHTML = `<a href="#" class="green-link">&lt; Share</a>`;

      footer.appendChild(footerLeft);
      footer.appendChild(footerRight);
      card.appendChild(main);
      card.appendChild(footer);
      container.appendChild(card);
    });
  }

  fetchAttempts(currentOffset);
});
