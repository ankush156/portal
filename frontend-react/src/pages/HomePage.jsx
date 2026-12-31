import { preferences } from '../lib/accountStorage';
import {TestSkeleton} from './PyqSetup';
import { memo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { useTheme } from '../context/ThemeContext';
import { AccountMenu } from '../components/AccountMenu';
import '../styles/home.css';

const SUBJECT_COLORS = ['#00b8a3', '#ffc01e', '#ff375f', '#60a5fa'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDatePretty(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

const StudyHeatmapCard = memo(function StudyHeatmapCard({
  heatmap,
  selectedYear,
  selectedDate,
  onYearChange,
  onSelectDate,
}) {
  const [tooltip, setTooltip] = useState({ visible: false, text: '', x: 0, y: 0 });
  const dailyStats = heatmap?.daily_stats || {};

  return (
    <>
      <section className="lc-card heatmap-card">
        <div className="heatmap-header">
          <div className="heatmap-title">
            <span>{heatmap?.total_submissions_year ?? 0}</span>submissions in {heatmap?.year ?? selectedYear}
          </div>
          <div className="heatmap-right-controls">
            <div className="heatmap-stats">
              <span>
                Total active days: <strong>{heatmap?.total_active_days ?? 0}</strong>
              </span>
              <span>
                All-time max streak: <strong>{heatmap?.all_time_max_streak ?? 0}</strong>
              </span>
            </div>
            <select
              className="heatmap-year-select"
              value={selectedYear}
              onChange={(e) => onYearChange(Number(e.target.value))}
            >
              {(heatmap?.available_years || [selectedYear]).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="heatmap-months-wrap">
          <div className="heatmap-months">
            {MONTH_NAMES.map((mName, mIdx) => {
              const y = heatmap?.year ?? selectedYear;
              const daysInMonth = new Date(y, mIdx + 1, 0).getDate();
              return (
                <div key={mName} className="month-block">
                  <div className="month-grid">
                    {Array.from({ length: daysInMonth }, (_, i) => {
                      const d = i + 1;
                      const iso = `${y}-${String(mIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                      const stat = dailyStats[iso] || { quizzes: 0, questions_solved: 0 };
                      const qCount = stat.quizzes || 0;
                      const lvl = qCount >= 4 ? '4' : qCount === 3 ? '3' : qCount === 2 ? '2' : qCount === 1 ? '1' : undefined;
                      return (
                        <div
                          key={iso}
                          className={`day-cell ${selectedDate === iso ? 'selected' : ''}`}
                          data-level={lvl}
                          onMouseEnter={(e) => {
                            const maxW = typeof window !== 'undefined' ? window.innerWidth : 1024;
                            setTooltip({
                              visible: true,
                              text: `${stat.questions_solved} solved • ${qCount} quiz${qCount === 1 ? '' : 'zes'} on ${formatDatePretty(iso)}`,
                              x: Math.min(Math.max(8, e.clientX + 10), Math.max(8, maxW - 230)),
                              y: Math.max(8, e.clientY - 34),
                            });
                          }}
                          onMouseLeave={() => setTooltip((t) => ({ ...t, visible: false }))}
                          onClick={() => onSelectDate(iso)}
                        />
                      );
                    })}
                  </div>
                  <div className="month-label">{mName}</div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {tooltip.visible && (
        <div
          className="heatmap-tooltip"
          style={{ display: 'block', left: tooltip.x, top: tooltip.y }}
        >
          {tooltip.text}
        </div>
      )}
    </>
  );
});

export function HomePage() {
  const navigate = useNavigate();
  const { isDark, toggleTheme } = useTheme();

  const [examGoal, setExamGoal] = useState(() => preferences.getItem('portal_exam_goal') || 'SSC CGL');
  const [subjectId, setSubjectId] = useState('');
  const [subSubjectId, setSubSubjectId] = useState('');
  const [topicId, setTopicId] = useState('');
  const [subTopicId, setSubTopicId] = useState('');
  const [questionCount, setQuestionCount] = useState(20);
  const [showFilters, setShowFilters] = useState(false);
  const [difficulty, setDifficulty] = useState('');
  const [rating, setRating] = useState('');
  const [askedIn, setAskedIn] = useState('');
  const [source, setSource] = useState('');
  const [historyFilter, setHistoryFilter] = useState('');
  const [popularity, setPopularity] = useState('');
  const [generating, setGenerating] = useState(false);

  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [selectedDate, setSelectedDate] = useState(null);
  const [activeSubject, setActiveSubject] = useState('Overall');

  const { data: hierarchy } = useQuery({
    queryKey: ['hierarchy'],
    queryFn: () => apiFetch('/api/hierarchy'),
    staleTime: 30 * 60_000,
  });

  const { data: filtersMeta } = useQuery({
    queryKey: ['filters-metadata'],
    queryFn: () => apiFetch('/api/filters-metadata'),
    enabled: showFilters,
    staleTime: 30 * 60_000,
  });

  const { data: statsData } = useQuery({
    queryKey: ['dashboard-stats', selectedYear],
    queryFn: () => apiFetch(`/api/dashboard/stats?year=${selectedYear}`),
    staleTime: 30_000, refetchOnWindowFocus: true, refetchOnMount: 'always',
  });

  const { data: insightsData } = useQuery({
    queryKey: ['dashboard-insights', activeSubject],
    queryFn: () => apiFetch(`/api/dashboard/insights?subject=${encodeURIComponent(activeSubject)}`),
    staleTime: 30_000, refetchOnWindowFocus: true, refetchOnMount: 'always',
  });

  const { data: recentData } = useQuery({
    queryKey: ['dashboard-recent', selectedDate],
    queryFn: () => {
      let url = '/api/dashboard/recent-exams?limit=10&offset=0';
      if (selectedDate) url += `&date=${encodeURIComponent(selectedDate)}`;
      return apiFetch(url);
    },
    staleTime: 30_000, refetchOnWindowFocus: true, refetchOnMount: 'always',
  });

  const subjects = hierarchy?.subjects || [];
  const subSubjects = (hierarchy?.subSubjects || []).filter((s) => s.subjectId === Number(subjectId));
  const topics = (hierarchy?.topics || []).filter((t) => t.subSubjectId === Number(subSubjectId));
  const subTopics = (hierarchy?.subTopics || []).filter((st) => st.topicId === Number(topicId));

  async function handleGenerateTest() {
    if (!subjectId) {
      alert('Please select a subject to generate a test.');
      return;
    }
    if (!questionCount || Number(questionCount) < 1) {
      alert('Please enter a valid number of questions.');
      return;
    }
    setGenerating(true);
    try {
      const data = await apiFetch('/api/generate-test', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: Number(subjectId),
          subSubjectId: subSubjectId ? Number(subSubjectId) : null,
          topicId: topicId ? Number(topicId) : null,
          subTopicId: subTopicId ? Number(subTopicId) : null,
          questionCount: Number(questionCount),
          difficulty: difficulty || null,
          rating: rating || null,
          askedIn: askedIn || null,
          source: source || null,
          history: historyFilter || null,
          popularity: popularity || null,
        }),
      });
      if (!data.questions?.length) {
        alert('No questions found for this selection. Try a broader topic.');
        return;
      }
      navigate(`/tests/${data.testId}?attemptNo=${data.nextAttemptNo}`);
    } catch (err) {
      alert(err.message || 'Something went wrong generating the test.');
    } finally {
      setGenerating(false);
    }
  }

  // Solved ring calculations
  const totalSolved = statsData?.total_solved || 0;
  const ringSubjects = statsData?.subjects || [];
  const arcTotal = 254;
  let runningOffset = 0;
  const ringSegments = ringSubjects.map((subj, idx) => {
    const color = SUBJECT_COLORS[idx % SUBJECT_COLORS.length];
    let seg = null;
    if (totalSolved > 0 && subj.solved > 0) {
      const segLen = Math.max(4, (subj.solved / totalSolved) * arcTotal - 4);
      seg = { segLen, offset: runningOffset, color };
      runningOffset += segLen + 4;
    }
    return { ...subj, color, seg };
  });

  // Insights calculations
  const solvedToday = insightsData?.daily_goal?.solved_today ?? 0;
  const target = insightsData?.daily_goal?.target ?? 50;
  const pctGoal = Math.min(100, Math.round((solvedToday / target) * 100));
  const spark = insightsData?.accuracy_trend || [];
  let polyStr = '';
  let areaStr = '';
  let lastPt = null;
  if (spark.length >= 2) {
    const minV = Math.min(...spark) - 5;
    const maxV = Math.max(...spark) + 5;
    const span = Math.max(1, maxV - minV);
    const pts = spark.map((v, i) => [
      Math.round(4 + i * (232 / (spark.length - 1))),
      Math.round(60 - ((v - minV) / span) * 50),
    ]);
    polyStr = pts.map((p) => p.join(',')).join(' ');
    areaStr = `M${pts[0][0]},${pts[0][1]} ` + pts.slice(1).map((p) => `L${p[0]},${p[1]}`).join(' ') + ` L${pts[pts.length - 1][0]},64 L${pts[0][0]},64 Z`;
    lastPt = pts[pts.length - 1];
  }

  const heatmap = statsData?.heatmap;
  const recentItems = recentData?.items || [];
  const todayFormatted = new Date().toLocaleString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  if(generating)return <TestSkeleton/>;
  return (
    <div className="page-home">
      {/* Top bar */}
      <div className="topbar">
        <div className="topbar-left">
          <select
            id="exam-goal"
            className="exam-goal-select"
            value={examGoal}
            onChange={(e) => {
              setExamGoal(e.target.value);
              preferences.setItem('portal_exam_goal', e.target.value);
            }}
          >
            {['SSC CGL', 'SSC CPO', 'SSC CHSL', 'JEE', 'NEET', 'UPSC'].map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          <div className="search-wrap">
            <span className="search-icon">&#128269;</span>
            <input type="text" placeholder="Search tests and subjects" className="search-input" />
          </div>
        </div>

        <div className="topbar-actions">
          <button id="theme-toggle" className="theme-toggle-btn" type="button" onClick={toggleTheme}>
            <span>{isDark ? '☀️' : '🌙'}</span>
            <span className="theme-mode-text">{isDark ? 'Light Mode' : 'Dark Mode'}</span>
          </button>
          <span className="topbar-icon">&#128276;</span>
          <AccountMenu />
        </div>
      </div>

      <div className="home-container">
        <div className="content-box">
          <div className="page-header">
            <h1>Home</h1>
            <span className="page-date">{todayFormatted}</span>
          </div>

          <section className="generator-card">
            <h2>Custom quiz generator</h2>

            <div className="generator-grid">
              <div className="field">
                <label htmlFor="subject">Subject</label>
                <select
                  id="subject"
                  value={subjectId}
                  onChange={(e) => {
                    setSubjectId(e.target.value);
                    setSubSubjectId('');
                    setTopicId('');
                    setSubTopicId('');
                  }}
                >
                  <option value="">Choose subject</option>
                  {subjects.map((s) => (
                    <option key={s.subjectId} value={s.subjectId}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="sub-subject">Sub subject</label>
                <select
                  id="sub-subject"
                  value={subSubjectId}
                  disabled={!subSubjects.length}
                  onChange={(e) => {
                    setSubSubjectId(e.target.value);
                    setTopicId('');
                    setSubTopicId('');
                  }}
                >
                  <option value="">{subSubjects.length ? 'Choose sub subject' : 'Select sub subject'}</option>
                  {subSubjects.map((s) => (
                    <option key={s.subSubjectId} value={s.subSubjectId}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="topic">Topic</label>
                <select
                  id="topic"
                  value={topicId}
                  disabled={!topics.length}
                  onChange={(e) => {
                    setTopicId(e.target.value);
                    setSubTopicId('');
                  }}
                >
                  <option value="">{topics.length ? 'Choose topic' : 'Select topic'}</option>
                  {topics.map((t) => (
                    <option key={t.topicId} value={t.topicId}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="sub-topic">Sub topic</label>
                <select
                  id="sub-topic"
                  value={subTopicId}
                  disabled={!subTopics.length}
                  onChange={(e) => setSubTopicId(e.target.value)}
                >
                  <option value="">{subTopics.length ? 'Choose sub topic' : 'Select sub topic'}</option>
                  {subTopics.map((st) => (
                    <option key={st.subTopicId} value={st.subTopicId}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="question-count">Number of questions</label>
                <input
                  type="number"
                  id="question-count"
                  min={1}
                  max={100}
                  value={questionCount}
                  onChange={(e) => setQuestionCount(e.target.value)}
                />
              </div>
            </div>

            <button
              type="button"
              className={`toggle-filters-btn ${showFilters ? 'active' : ''}`}
              onClick={() => setShowFilters((s) => !s)}
            >
              ⚙️ More Filters <span className="toggle-icon">⌄</span>
            </button>

            {showFilters && (
              <div className="advanced-filters-panel" style={{ display: 'block' }}>
                <div className="filters-grid">
                  <div className="filter-col">
                    <div className="filter-col-title">Difficulty &amp; Ratings</div>
                    <div className="field">
                      <label htmlFor="filter-difficulty">Adaptive Score</label>
                      <select id="filter-difficulty" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                        <option value="">All Difficulties</option>
                        <option value="easy">Easy (Score &gt; 85)</option>
                        <option value="medium">Medium (Score 70-85)</option>
                        <option value="hard">Hard (Score &lt; 70)</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="filter-rating">Creator Rating</label>
                      <select id="filter-rating" value={rating} onChange={(e) => setRating(e.target.value)}>
                        <option value="">All Ratings</option>
                        <option value="easy">Easy (Rating &lt; 40)</option>
                        <option value="medium">Medium (Rating 40-75)</option>
                        <option value="hard">Hard (Rating &gt; 75)</option>
                      </select>
                    </div>
                  </div>

                  <div className="filter-col">
                    <div className="filter-col-title">Metadata</div>
                    <div className="field">
                      <label htmlFor="filter-asked-in">Exam (Asked In)</label>
                      <select id="filter-asked-in" value={askedIn} onChange={(e) => setAskedIn(e.target.value)}>
                        <option value="">Any Exam</option>
                        {(filtersMeta?.asked_in || []).map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="filter-source">Source</label>
                      <select id="filter-source" value={source} onChange={(e) => setSource(e.target.value)}>
                        <option value="">Any Source</option>
                        {(filtersMeta?.source || []).map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="filter-col">
                    <div className="filter-col-title">My History</div>
                    <div className="field">
                      <label htmlFor="filter-history">Attempt Status</label>
                      <select id="filter-history" value={historyFilter} onChange={(e) => setHistoryFilter(e.target.value)}>
                        <option value="">Any Questions</option>
                        <option value="unattempted">Only Unattempted</option>
                        <option value="mistakes">Only Mistakes</option>
                        <option value="watch_out">Only Watch-Out</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="filter-popularity">Popularity</label>
                      <select id="filter-popularity" value={popularity} onChange={(e) => setPopularity(e.target.value)}>
                        <option value="">Random (Default)</option>
                        <option value="most_attempted">Most Attempted</option>
                        <option value="least_attempted">Least Attempted</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <button type="button" className="generate-btn" disabled={generating} onClick={handleGenerateTest}>
              {generating ? 'Generating...' : 'Generate test'}
            </button>
          </section>
        </div>

        {/* LeetCode-Proportioned Dashboard */}
        <div className="lc-layout">
          <aside className="lc-card lc-left-panel">
            <div className={`lp-filter-chip ${activeSubject !== 'Overall' ? 'visible' : ''}`}>
              <span>Showing: {activeSubject}</span>
              <button type="button" title="Reset to Overall" onClick={() => setActiveSubject('Overall')}>
                &times;
              </button>
            </div>

            <div className="lp-section">
              <div className="lp-title">
                <span>Daily Goal</span>
                <span className="lp-sub">
                  {solvedToday} / {target} Qs
                </span>
              </div>
              <div className="goal-bar-track">
                <div className="goal-bar-fill" style={{ width: `${pctGoal}%` }} />
              </div>
              <div className="lp-stats-grid">
                <div className="lp-stat-box">
                  <div className="lp-stat-val">
                    <span>{insightsData?.overall_accuracy ?? 0}%</span>
                    {insightsData?.trend_delta ? (
                      <span className={insightsData.trend_delta > 0 ? 'lp-trend-up' : 'lp-trend-down'}>
                        {insightsData.trend_delta > 0 ? '+' : ''}
                        {insightsData.trend_delta}%
                      </span>
                    ) : null}
                  </div>
                  <div className="lp-stat-lbl">
                    {activeSubject === 'Overall' ? 'Overall Accuracy' : `${activeSubject} Accuracy`}
                  </div>
                </div>
                <div className="lp-stat-box">
                  <div className="lp-stat-val">
                    <span>{insightsData?.avg_speed_sec ?? 0}s</span> <span className="lp-sub">/ Q</span>
                  </div>
                  <div className="lp-stat-lbl">Avg. Speed</div>
                </div>
              </div>
            </div>

            <div className="lp-divider" />

            <div className="lp-section">
              <div className="lp-title">
                <span>Accuracy Trend</span>
                <span className="lp-sub">Last 10 tests</span>
              </div>
              <div className="spark-wrap">
                <svg width="100%" height="68" viewBox="0 0 240 68" preserveAspectRatio="none">
                  <defs>
                    <linearGradient id="sparkGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#2cbb5d" stopOpacity="0.32" />
                      <stop offset="100%" stopColor="#2cbb5d" stopOpacity="0.0" />
                    </linearGradient>
                  </defs>
                  {areaStr && <path d={areaStr} fill="url(#sparkGrad)" />}
                  {polyStr && (
                    <polyline
                      points={polyStr}
                      fill="none"
                      stroke="#2cbb5d"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  {lastPt && <circle cx={lastPt[0]} cy={lastPt[1]} r="3.5" fill="#2cbb5d" />}
                </svg>
                <div className="spark-footer">
                  <span>{spark.length >= 2 ? `Min: ${Math.min(...spark)}%` : spark.length === 1 ? `Latest: ${spark[0]}%` : 'Not enough tests yet'}</span>
                  <span>{spark.length >= 2 ? `Latest: ${spark[spark.length - 1]}%` : ''}</span>
                </div>
              </div>
            </div>

            <div className="lp-divider" />

            <div className="lp-section">
              <div className="lp-title">
                <span>{insightsData?.bars_title || 'Subject Accuracy'}</span>
              </div>
              <div className="subj-acc-list">
                {(insightsData?.bars || []).length ? (
                  insightsData.bars.map((b) => {
                    const barColor = b.pct >= 75 ? '#2cbb5d' : b.pct >= 60 ? '#ffc01e' : '#ff375f';
                    return (
                      <div key={b.name} className="subj-acc-item">
                        <div className="subj-acc-row">
                          <span>{b.name}</span>
                          <strong>{b.pct}%</strong>
                        </div>
                        <div className="subj-acc-track">
                          <div className="subj-acc-fill" style={{ width: `${b.pct}%`, background: barColor }} />
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="lp-sub">No subject attempts yet</div>
                )}
              </div>
            </div>

            <div className="lp-divider" />

            <div className="lp-section">
              <div className="lp-title">
                <span>Needs Focus</span>
                <span className="lp-sub">Lowest accuracy</span>
              </div>
              <div className="weak-list">
                {(insightsData?.weak_topics || []).length ? (
                  insightsData.weak_topics.map((w) => (
                    <div key={w.name} className="weak-item">
                      <div style={{ minWidth: 0 }}>
                        <div className="weak-name" title={w.name}>
                          {w.name}
                        </div>
                        <div className="weak-meta">
                          {w.accuracy}% accuracy ({w.total} Qs)
                        </div>
                      </div>
                      <Link className="revise-mini-btn" to="/revision">
                        Revise
                      </Link>
                    </div>
                  ))
                ) : (
                  <div className="lp-sub">No weak topics detected yet</div>
                )}
              </div>
            </div>

            <div className="lp-quick-row">
              <Link to="/revision" className="lp-quick-pill">
                <span>Mistakes</span>
                <strong>{insightsData?.mistakes_count ?? 0}</strong>
              </Link>
              <Link to="/bookmarks" className="lp-quick-pill">
                <span>Bookmarks</span>
                <strong>{insightsData?.bookmarks_count ?? 0}</strong>
              </Link>
            </div>
          </aside>

          <div className="lc-right-col">
            <div className="lc-top-row">
              <section className="lc-card solved-card">
                <div className="ring-wrap">
                  <svg id="solved-ring-svg" width="132" height="132" viewBox="0 0 132 132">
                    <circle
                      className="ring-track"
                      cx="66"
                      cy="66"
                      r="54"
                      fill="none"
                      strokeWidth="6"
                      strokeDasharray="254 340"
                      strokeLinecap="round"
                      transform="rotate(135 66 66)"
                    />
                    {ringSegments.map((s) =>
                      s.seg ? (
                        <circle
                          key={s.name}
                          className="ring-seg"
                          cx="66"
                          cy="66"
                          r="54"
                          fill="none"
                          stroke={s.color}
                          strokeWidth="6"
                          strokeDasharray={`${s.seg.segLen} 340`}
                          strokeDashoffset={-s.seg.offset}
                          strokeLinecap="round"
                          transform="rotate(135 66 66)"
                        />
                      ) : null
                    )}
                  </svg>
                  <div className="ring-center">
                    <div className="ring-number">{totalSolved}</div>
                    <div className="ring-label">Solved</div>
                  </div>
                </div>

                <div className="subject-pills">
                  {ringSegments.map((subj) => (
                    <div
                      key={subj.name}
                      className={`subj-pill ${activeSubject === subj.name ? 'active' : ''}`}
                      onClick={() => setActiveSubject(activeSubject === subj.name ? 'Overall' : subj.name)}
                    >
                      <span className="subj-name" style={{ color: subj.color }} title={subj.name}>
                        {subj.name}
                      </span>
                      <span className="subj-count">{subj.solved}</span>
                    </div>
                  ))}
                </div>
              </section>

              <section className="lc-card badges-card">
                <div className="badges-top">
                  <div>
                    <div className="badges-label">Badges</div>
                    <div className="badges-count">{statsData?.badges?.count ?? 0}</div>
                  </div>
                  <div className="badge-emblem">
                    <svg width="52" height="52" viewBox="0 0 64 64" fill="none">
                      <polygon
                        points="32,4 58,18 58,46 32,60 6,46 6,18"
                        stroke="rgba(148,163,184,0.35)"
                        strokeWidth="3"
                        fill="rgba(44,187,93,0.12)"
                      />
                      <text x="32" y="38" textAnchor="middle" fill="#2cbb5d" fontSize="16" fontWeight="700">
                        {statsData?.badges?.count ?? 0}
                      </text>
                    </svg>
                  </div>
                </div>
                <div>
                  <div className="locked-label">Next Milestone</div>
                  <div className="locked-title">
                    {statsData?.badges?.next_locked
                      ? `${statsData.badges.next_locked.title} (${statsData.badges.next_locked.progress})`
                      : 'Complete your first quiz'}
                  </div>
                </div>
              </section>
            </div>

            <StudyHeatmapCard
              heatmap={heatmap}
              selectedYear={selectedYear}
              selectedDate={selectedDate}
              onYearChange={(y) => {
                setSelectedYear(y);
                setSelectedDate(null);
              }}
              onSelectDate={(iso) => setSelectedDate((prev) => (prev === iso ? null : iso))}
            />

            <section className="lc-card recent-card">
              <div className="recent-header">
                <div className="recent-header-left">
                  <div className="recent-tab">&#128221; Recent Exams</div>
                  {selectedDate && (
                    <span className="date-filter-chip" style={{ display: 'inline-flex' }}>
                      <span>{formatDatePretty(selectedDate)}</span>
                      <button type="button" onClick={() => setSelectedDate(null)}>
                        &times;
                      </button>
                    </span>
                  )}
                </div>
                <Link to="/attempted" className="view-all-link">
                  View all attempts &rsaquo;
                </Link>
              </div>
              <div className="recent-list">
                {recentItems.length === 0 ? (
                  <div className="scroll-hint">
                    {selectedDate
                      ? `No exams or quizzes attempted on ${formatDatePretty(selectedDate)}.`
                      : 'No exams attempted yet. Generate a test above to get started!'}
                  </div>
                ) : (
                  recentItems.map((item) => {
                    const dt = item.attempt_date
                      ? new Date(item.attempt_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                      : '';
                    const scoreText = item.score != null ? `Score: ${item.score}` : `${item.total_questions} Qs`;
                    const accText = item.accuracy != null ? `${item.accuracy}% accuracy` : '';
                    return (
                      <div key={item.id} className="exam-row">
                        <div className="exam-main">
                          <div className="exam-title">{item.test_name}</div>
                          <div className="exam-meta">{[dt, accText].filter(Boolean).join(' • ')}</div>
                        </div>
                        <div className="exam-right">
                          <span className="score-pill">{scoreText}</span>
                          <Link className="analysis-btn" to={item.review_url}>
                            Analysis
                          </Link>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
