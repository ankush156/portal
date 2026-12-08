document.addEventListener('DOMContentLoaded', () => {
  // ------------------------------------------------------------
  // 1. Light / Dark Mode Toggle
  // ------------------------------------------------------------
  const themeToggleBtn = document.getElementById('theme-toggle');
  const themeIcon = document.getElementById('theme-icon');
  const themeLabel = document.getElementById('theme-label');

  function syncThemeUI() {
    const isDark = document.body.classList.contains('dark');
    if (themeIcon) themeIcon.innerHTML = isDark ? '&#9728;&#65039;' : '&#127769;';
    if (themeLabel) themeLabel.textContent = isDark ? 'Light Mode' : 'Dark Mode';
  }

  if (localStorage.getItem('portal_theme') === 'dark') {
    document.body.classList.add('dark');
  }
  syncThemeUI();

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      document.body.classList.toggle('dark');
      localStorage.setItem('portal_theme', document.body.classList.contains('dark') ? 'dark' : 'light');
      syncThemeUI();
    });
  }

  // ------------------------------------------------------------
  // 2. Dashboard State
  // ------------------------------------------------------------
  let selectedYear = new Date().getFullYear();
  let selectedDate = null;
  let examsOffset = 0;
  let examsHasMore = false;
  let examsLoading = false;

  const SUBJECT_COLORS = ['#00b8a3', '#ffc01e', '#ff375f', '#60a5fa'];

  const totalSolvedEl = document.getElementById('total-solved-num');
  const ringSvg = document.getElementById('solved-ring-svg');
  const subjectPillsEl = document.getElementById('subject-pills');
  const badgesCountEl = document.getElementById('badges-count');
  const badgeEmblemNum = document.getElementById('badge-emblem-num');
  const lockedTitleEl = document.getElementById('locked-title');

  const heatmapSummaryEl = document.getElementById('heatmap-summary');
  const activeDaysEl = document.getElementById('active-days-num');
  const maxStreakEl = document.getElementById('max-streak-num');
  const yearSelectEl = document.getElementById('heatmap-year-select');
  const heatmapMonthsEl = document.getElementById('heatmap-months');
  const tooltipEl = document.getElementById('heatmap-tooltip');

  const recentListEl = document.getElementById('recent-list');
  const recentStatusEl = document.getElementById('recent-status');
  const dateFilterChip = document.getElementById('date-filter-chip');
  const dateFilterLabel = document.getElementById('date-filter-label');
  const clearDateBtn = document.getElementById('clear-date-filter');

  function formatDatePretty(isoDate) {
    const [y, m, d] = isoDate.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }

  function renderSolvedRing(totalSolved, subjects) {
    if (totalSolvedEl) totalSolvedEl.textContent = totalSolved;
    if (!ringSvg || !subjectPillsEl) return;

    // Remove previous segment circles
    ringSvg.querySelectorAll('.ring-seg').forEach((el) => el.remove());
    subjectPillsEl.innerHTML = '';

    const arcTotal = 254;
    let offset = 0;

    subjects.forEach((subj, idx) => {
      const color = SUBJECT_COLORS[idx % SUBJECT_COLORS.length];

      // Pill (solved count only, no /total)
      const pill = document.createElement('div');
      pill.className = 'subj-pill';
      pill.innerHTML = `
        <span class="subj-name" style="color:${color};" title="${subj.name}">${subj.name}</span>
        <span class="subj-count">${subj.solved}</span>
      `;
      subjectPillsEl.appendChild(pill);

      // Ring segment
      if (totalSolved > 0 && subj.solved > 0) {
        const segLen = Math.max(4, (subj.solved / totalSolved) * arcTotal - 4);
        const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        circle.setAttribute('class', 'ring-seg');
        circle.setAttribute('cx', '66');
        circle.setAttribute('cy', '66');
        circle.setAttribute('r', '54');
        circle.setAttribute('fill', 'none');
        circle.setAttribute('stroke', color);
        circle.setAttribute('stroke-width', '6');
        circle.setAttribute('stroke-dasharray', `${segLen} 340`);
        circle.setAttribute('stroke-dashoffset', `${-offset}`);
        circle.setAttribute('stroke-linecap', 'round');
        circle.setAttribute('transform', 'rotate(135 66 66)');
        ringSvg.appendChild(circle);
        offset += segLen + 4;
      }
    });
  }

  function renderHeatmap(heatmap) {
    if (!heatmapMonthsEl) return;
    heatmapMonthsEl.innerHTML = '';

    const year = heatmap.year;
    const dailyStats = heatmap.daily_stats || {};

    if (activeDaysEl) activeDaysEl.textContent = heatmap.total_active_days ?? 0;
    if (maxStreakEl) maxStreakEl.textContent = heatmap.all_time_max_streak ?? 0;

    if (!selectedDate && heatmapSummaryEl) {
      heatmapSummaryEl.innerHTML = `<span>${heatmap.total_submissions_year ?? 0}</span>submissions in ${year}`;
    }

    if (yearSelectEl) {
      yearSelectEl.innerHTML = '';
      (heatmap.available_years || [year]).forEach((y) => {
        const opt = document.createElement('option');
        opt.value = String(y);
        opt.textContent = String(y);
        if (y === year) opt.selected = true;
        yearSelectEl.appendChild(opt);
      });
    }

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    monthNames.forEach((mName, mIdx) => {
      const block = document.createElement('div');
      block.className = 'month-block';
      const grid = document.createElement('div');
      grid.className = 'month-grid';

      const daysInMonth = new Date(year, mIdx + 1, 0).getDate();
      for (let d = 1; d <= daysInMonth; d++) {
        const iso = `${year}-${String(mIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const stat = dailyStats[iso] || { quizzes: 0, questions_solved: 0 };

        const cell = document.createElement('div');
        cell.className = 'day-cell';
        if (selectedDate === iso) cell.classList.add('selected');

        const qCount = stat.quizzes || 0;
        if (qCount === 1) cell.dataset.level = '1';
        else if (qCount === 2) cell.dataset.level = '2';
        else if (qCount === 3) cell.dataset.level = '3';
        else if (qCount >= 4) cell.dataset.level = '4';

        cell.addEventListener('mouseenter', (e) => {
          if (!tooltipEl) return;
          tooltipEl.style.display = 'block';
          tooltipEl.textContent = `${stat.questions_solved} solved \u2022 ${qCount} quiz${qCount === 1 ? '' : 'zes'} on ${formatDatePretty(iso)}`;
          tooltipEl.style.left = `${e.clientX + 10}px`;
          tooltipEl.style.top = `${e.clientY - 30}px`;
        });
        cell.addEventListener('mouseleave', () => {
          if (tooltipEl) tooltipEl.style.display = 'none';
        });

        cell.addEventListener('click', () => {
          if (selectedDate === iso) {
            clearDaySelection(heatmap);
            return;
          }
          selectedDate = iso;
          heatmapMonthsEl.querySelectorAll('.day-cell.selected').forEach((c) => c.classList.remove('selected'));
          cell.classList.add('selected');

          if (heatmapSummaryEl) {
            heatmapSummaryEl.innerHTML = `<span>${stat.questions_solved}</span>questions solved &bull; <strong>${qCount}</strong> quiz${qCount === 1 ? '' : 'zes'} on ${formatDatePretty(iso)}`;
          }
          if (dateFilterChip && dateFilterLabel) {
            dateFilterLabel.textContent = formatDatePretty(iso);
            dateFilterChip.style.display = 'inline-flex';
          }
          loadRecentExams(true);
        });

        grid.appendChild(cell);
      }

      const lbl = document.createElement('div');
      lbl.className = 'month-label';
      lbl.textContent = mName;
      block.appendChild(grid);
      block.appendChild(lbl);
      heatmapMonthsEl.appendChild(block);
    });
  }

  let latestHeatmapData = null;

  function clearDaySelection(heatmap) {
    selectedDate = null;
    if (heatmapMonthsEl) {
      heatmapMonthsEl.querySelectorAll('.day-cell.selected').forEach((c) => c.classList.remove('selected'));
    }
    if (dateFilterChip) dateFilterChip.style.display = 'none';
    if (heatmap && heatmapSummaryEl) {
      heatmapSummaryEl.innerHTML = `<span>${heatmap.total_submissions_year ?? 0}</span>submissions in ${heatmap.year}`;
    }
    loadRecentExams(true);
  }

  if (clearDateBtn) {
    clearDateBtn.addEventListener('click', () => clearDaySelection(latestHeatmapData));
  }

  if (yearSelectEl) {
    yearSelectEl.addEventListener('change', () => {
      selectedYear = Number(yearSelectEl.value);
      selectedDate = null;
      if (dateFilterChip) dateFilterChip.style.display = 'none';
      loadDashboardStats();
      loadRecentExams(true);
    });
  }

  async function loadDashboardStats() {
    try {
      const res = await fetch(`/api/dashboard/stats?year=${selectedYear}`);
      if (!res.ok) return;
      const data = await res.json();

      renderSolvedRing(data.total_solved || 0, data.subjects || []);

      if (data.badges) {
        if (badgesCountEl) badgesCountEl.textContent = data.badges.count ?? 0;
        if (badgeEmblemNum) badgeEmblemNum.textContent = data.badges.count ?? 0;
        if (lockedTitleEl && data.badges.next_locked) {
          lockedTitleEl.textContent = `${data.badges.next_locked.title} (${data.badges.next_locked.progress})`;
        }
      }

      if (data.heatmap) {
        latestHeatmapData = data.heatmap;
        renderHeatmap(data.heatmap);
      }
    } catch (_) {}
  }

  async function loadRecentExams(reset = false) {
    if (examsLoading) return;
    if (reset) {
      examsOffset = 0;
      examsHasMore = false;
      if (recentListEl) recentListEl.innerHTML = '';
    }

    examsLoading = true;
    if (recentStatusEl) recentStatusEl.textContent = 'Loading...';

    try {
      let url = `/api/dashboard/recent-exams?limit=5&offset=${examsOffset}`;
      if (selectedDate) url += `&date=${encodeURIComponent(selectedDate)}`;

      const res = await fetch(url);
      if (!res.ok) return;
      const data = await res.json();
      const items = data.items || [];
      examsHasMore = Boolean(data.has_more);

      if (reset && items.length === 0) {
        if (recentStatusEl) {
          recentStatusEl.textContent = selectedDate
            ? `No exams or quizzes attempted on ${formatDatePretty(selectedDate)}.`
            : 'No exams attempted yet. Generate a test above to get started!';
        }
        return;
      }

      items.forEach((item) => {
        const row = document.createElement('div');
        row.className = 'exam-row';

        const dt = item.attempt_date
          ? new Date(item.attempt_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
          : '';
        const scoreText = item.score !== null && item.score !== undefined
          ? `Score: ${item.score}`
          : `${item.total_questions} Qs`;
        const accText = item.accuracy !== null && item.accuracy !== undefined
          ? `${item.accuracy}% accuracy`
          : '';

        row.innerHTML = `
          <div>
            <div class="exam-title">${item.test_name}</div>
            <div class="exam-meta">${[dt, accText].filter(Boolean).join(' \u2022 ')}</div>
          </div>
          <div class="exam-right">
            <span class="score-pill">${scoreText}</span>
            <a class="analysis-btn" href="${item.review_url}">Analysis</a>
          </div>
        `;
        recentListEl.appendChild(row);
      });

      examsOffset += items.length;
      if (recentStatusEl) {
        recentStatusEl.textContent = examsHasMore
          ? 'Scroll down to load more...'
          : `Showing ${examsOffset} exam${examsOffset === 1 ? '' : 's'}`;
      }
    } finally {
      examsLoading = false;
    }
  }

  window.addEventListener('scroll', () => {
    if (
      examsHasMore &&
      !examsLoading &&
      window.innerHeight + window.scrollY >= document.body.offsetHeight - 100
    ) {
      loadRecentExams(false);
    }
  });

  loadDashboardStats();
  loadRecentExams(true);
});
