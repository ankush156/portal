import { startPaper } from '../lib/pyq';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import '../styles/attempted.css';

function getTitle(a) {
  if (a.companionSegmentId) return a.mockName+' · Attempt '+a.companionAttemptNo;
  if (a.mockName) return a.mockName;
  const parts = [];
  if (a.subjectName) parts.push(a.subjectName);
  if (a.subSubjectName) parts.push(a.subSubjectName);
  if (a.topicName) parts.push(`(${a.topicName})`);
  return parts.length ? parts.join(' - ') : 'Practice Test';
}

function getTier(acc) {
  const val = Number(acc) || 0;
  if (val >= 70) return { key: 'high', cls: '' };
  if (val >= 50) return { key: 'mid', cls: 'tier-mid' };
  return { key: 'low', cls: 'tier-low' };
}

function getDaysAgo(startedAt) {
  if (!startedAt) return 999;
  const d = new Date(startedAt);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfItem = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.max(0, Math.round((startOfToday - startOfItem) / 86400000));
}

function getGroupLabel(daysAgo) {
  if (daysAgo === 0) return 'Today';
  if (daysAgo <= 7) return 'Last 7 Days';
  if (daysAgo <= 30) return 'Last 30 Days';
  return 'Earlier';
}

function fmtDuration(sec) {
  const total = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

export function AttemptedTestsPage() {
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState('recent');
  const [dateRange, setDateRange] = useState('all');
  const [snapshotPeriod, setSnapshotPeriod] = useState('week');
  const [typeFilter, setTypeFilter] = useState([]);
  const [perfFilter, setPerfFilter] = useState([]);
  const [subjFilter, setSubjFilter] = useState([]);

  const navigate = useNavigate();
  const [limit,setLimit] = useState(100);
  const [starting,setStarting] = useState(false);
  async function restart(segmentId) {
    if(starting || !window.confirm('Start another attempt for this Companion mock?')) return;
    setStarting(true);
    try {
      const result=await apiFetch('/api/companion/segments/'+encodeURIComponent(segmentId)+'/start-mock?reattempt=true',{method:'POST'});
      navigate(result.companion?.attemptId?'/analysis/'+result.companion.attemptId:'/tests/'+result.test_id);
    } catch(error){window.alert(error.message)}
    finally{setStarting(false)}
  }
  const { data, isLoading } = useQuery({
    queryKey: ['user-attempts',limit],
    queryFn: () => apiFetch('/api/user/attempts?offset=0&limit='+limit),
    staleTime: 0,
  });

  const allAttempts = data?.attempts || [];

  const toggle = (setter, val) =>
    setter((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));

  const maxSnapDays = snapshotPeriod === 'day' ? 0 : snapshotPeriod === 'week' ? 7 : 30;
  const snapItems = allAttempts.filter((a) => getDaysAgo(a.startedAt) <= maxSnapDays);
  const snapAvgAcc = snapItems.length
    ? `${(snapItems.reduce((s, a) => s + (Number(a.accuracy) || 0), 0) / snapItems.length).toFixed(1)}%`
    : '--';
  const snapBest = snapItems.length ? Math.max(...snapItems.map((a) => Number(a.score) || 0)) : '--';
  const snapAvgPct = snapItems.length
    ? `${(
        snapItems.reduce((s, a) => {
          const maxM = a.maxMarks ?? Math.max(1, (Number(a.totalQuestions) || 1) * 2);
          return s + ((Number(a.score) || 0) / (maxM||1)) * 100;
        }, 0) / snapItems.length
      ).toFixed(1)}%`
    : '--';

  const typeCounts = { mock_pyq: 0, topic_practice: 0 };
  const perfCounts = { high: 0, mid: 0, low: 0 };
  const subjCounts = {};
  allAttempts.forEach((a) => {
    typeCounts[a.mockName ? 'mock_pyq' : 'topic_practice'] += 1;
    perfCounts[getTier(a.accuracy).key] += 1;
    const subj = a.mockName ? 'Mock / Full Paper' : a.subjectName || 'Other';
    subjCounts[subj] = (subjCounts[subj] || 0) + 1;
  });

  let list = allAttempts.filter((a) => {
    const days = getDaysAgo(a.startedAt);
    if (dateRange === 'today' && days > 0) return false;
    if (dateRange === '7d' && days > 7) return false;
    if (dateRange === '30d' && days > 30) return false;
    if (search.trim() && !getTitle(a).toLowerCase().includes(search.trim().toLowerCase())) return false;
    const tType = a.mockName ? 'mock_pyq' : 'topic_practice';
    if (typeFilter.length && !typeFilter.includes(tType)) return false;
    if (perfFilter.length && !perfFilter.includes(getTier(a.accuracy).key)) return false;
    const subj = a.mockName ? 'Mock / Full Paper' : a.subjectName || 'Other';
    if (subjFilter.length && !subjFilter.includes(subj)) return false;
    return true;
  });

  if (sortMode === 'recent') list = [...list].sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  else if (sortMode === 'oldest') list = [...list].sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));
  else if (sortMode === 'low') list = [...list].sort((a, b) => (Number(a.accuracy) || 0) - (Number(b.accuracy) || 0));
  else if (sortMode === 'high') {
    list = [...list].sort((a, b) => {
      const pA = (Number(a.score) || 0) / Math.max(1, (Number(a.totalQuestions) || 1) * 2);
      const pB = (Number(b.score) || 0) / Math.max(1, (Number(b.totalQuestions) || 1) * 2);
      return pB - pA;
    });
  }

  const groups = {};
  list.forEach((a) => {
    const g = sortMode === 'recent' ? getGroupLabel(getDaysAgo(a.startedAt)) : 'Sorted Results';
    (groups[g] = groups[g] || []).push(a);
  });

  const chips = [];
  const rangeLabels = { today: 'Today', '7d': 'Last 7 Days', '30d': 'Last 30 Days' };
  const typeLabels = { mock_pyq: 'Mock / Full Tests', topic_practice: 'Topic / Practice' };
  const perfLabels = { high: 'Strong (≥ 70%)', mid: 'Moderate (50–69%)', low: 'Needs Work (< 50%)' };
  if (dateRange !== 'all') chips.push({ label: rangeLabels[dateRange], clear: () => setDateRange('all') });
  if (search.trim()) chips.push({ label: `Search: "${search.trim()}"`, clear: () => setSearch('') });
  typeFilter.forEach((v) => chips.push({ label: typeLabels[v], clear: () => toggle(setTypeFilter, v) }));
  perfFilter.forEach((v) => chips.push({ label: perfLabels[v], clear: () => toggle(setPerfFilter, v) }));
  subjFilter.forEach((v) => chips.push({ label: v, clear: () => toggle(setSubjFilter, v) }));

  return (
    <div className="page-attempted">
      <div className="attempted-shell" style={{ padding: '28px 28px 64px' }}>
        <section className="top-card">
          <div className="header-row">
            <div className="header-title">
              <h1>Your Attempted Tests &amp; Quizzes</h1>
              <p>Review solutions, inspect accuracy trends, and reattempt weak topics</p>
            </div>
            <div className="right-controls">
              <div className="search-box">
                <span className="search-icon">🔍</span>
                <input
                  type="text"
                  placeholder="Search attempted tests..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select className="sort-select" value={sortMode} onChange={(e) => setSortMode(e.target.value)}>
                <option value="recent">Most Recent</option>
                <option value="oldest">Oldest First</option>
                <option value="low">Lowest Accuracy</option>
                <option value="high">Highest Score %</option>
              </select>
            </div>
          </div>
        </section>

        <div className="body-grid">
          <div className="list-col">
            {chips.length > 0 && (
              <div className="active-chips-bar">
                {chips.map((ch, idx) => (
                  <button key={idx} type="button" className="filter-chip" onClick={ch.clear}>
                    <span>{ch.label}</span> <span>×</span>
                  </button>
                ))}
                <button
                  type="button"
                  className="clear-chips-btn"
                  onClick={() => {
                    setDateRange('all');
                    setTypeFilter([]);
                    setPerfFilter([]);
                    setSubjFilter([]);
                    setSearch('');
                    setSortMode('recent');
                  }}
                >
                  Clear all
                </button>
              </div>
            )}

            <div className="list-col">
              {isLoading ? (
                <div className="empty-state">Loading attempts...</div>
              ) : list.length === 0 ? (
                <div className="empty-state">No attempted tests match your current filters.</div>
              ) : (
                Object.entries(groups).map(([groupName, items]) => (
                  <div key={groupName}>
                    <div className="group-header">
                      <span>{groupName}</span>
                      <span>
                        {items.length} {items.length === 1 ? 'attempt' : 'attempts'}
                      </span>
                    </div>
                    <div className="cards-stack">
                      {items.map((attempt) => {
                        const tier = getTier(attempt.accuracy);
                        const maxMarks = attempt.maxMarks ?? Math.max(1, (Number(attempt.totalQuestions) || 1) * 2);
                        const fillPct = Math.min(100, Math.max(0, ((Number(attempt.score) || 0) / (maxMarks||1)) * 100)).toFixed(1);
                        const dateStr = new Date(attempt.startedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                        const isMock = Boolean(attempt.mockName);

                        return (
                          <article key={attempt.attemptId} className={`attempt-card ${tier.cls}`.trim()}>
                            <div className="card-top">
                              <div className="title-block">
                                <div className="badges-row">
                                  <span className={`type-pill ${attempt.companionSegmentId ? 'topic' : isMock ? 'pyq' : 'topic'}`}>
                                    {attempt.pyqPaper ? 'Previous Year' : attempt.companionSegmentId ? 'Companion' : isMock ? 'Mock / Full' : 'Topic Practice'}
                                  </span>
                                  <span className="date-text">
                                    {dateStr} • ⏱ {fmtDuration(attempt.timeTaken)}
                                  </span>
                                </div>
                                <div className="card-title">{getTitle(attempt)}</div>
                                {attempt.planTitle&&<div className="date-text">{attempt.planTitle}</div>}
                              </div>
                              <div className="score-box">
                                <div className="score-num">
                                  {attempt.score} <span>/ {maxMarks}</span>
                                </div>
                                <div className="acc-pill">{(Number(attempt.accuracy) || 0).toFixed(1)}% Acc</div>
                              </div>
                            </div>

                            <div className="progress-track">
                              <div className="progress-fill" style={{ width: `${fillPct}%` }} />
                            </div>

                            <div className="card-bottom">
                              <div className="micro-stats">
                                <span className="micro-stat">
                                  <span className="dot dot-g" /> {attempt.correctCount} Correct
                                </span>
                                <span className="micro-stat">
                                  <span className="dot dot-r" /> {attempt.incorrectCount} Wrong
                                </span>
                                <span className="micro-stat">
                                  <span className="dot dot-s" /> {attempt.unansweredCount} Skipped
                                </span>
                              </div>
                              <div className="actions">
                                <Link className="btn" to={`/tests/${attempt.testId}?mode=analysis&attemptId=${attempt.attemptId}`}>
                                  Solution
                                </Link>
                                <Link className="btn" to={`/analysis/${attempt.attemptId}`}>
                                  Analysis
                                </Link>
                                {attempt.pyqPaper ?
                                  <button type="button" className="btn btn-primary"
                                    onClick={()=>startPaper(navigate,attempt.pyqPaper,attempt.pyqSection)}>Re-attempt →</button> :
                                attempt.companionSegmentId ?
                                  <button type="button" className="btn btn-primary" disabled={starting}
                                    onClick={()=>restart(attempt.companionSegmentId)}>Reattempt →</button> :
                                <Link
                                  className="btn btn-primary"
                                  to={`/tests/${attempt.testId}`}
                                  onClick={(e) => {
                                    if (!window.confirm('Are you sure you want to start a new reattempt for this test?')) {
                                      e.preventDefault();
                                    }
                                  }}
                                >
                                  Reattempt →
                                </Link>}
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
              {allAttempts.length===limit&&<button className="btn" onClick={()=>setLimit(limit+100)}>Load older attempts</button>}
            </div>
          </div>

          <aside className="right-col">
            <div className="side-card">
              <div className="side-title">
                <span>Performance Snapshot</span>
                <select className="snapshot-select" value={snapshotPeriod} onChange={(e) => setSnapshotPeriod(e.target.value)}>
                  <option value="day">Today</option>
                  <option value="week">This Week</option>
                  <option value="month">This Month</option>
                </select>
              </div>
              <div className="kpi-grid">
                <div className="kpi-box">
                  <div className="kpi-val">{snapItems.length}</div>
                  <div className="kpi-lbl">Attempted</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-val" style={{ color: 'var(--accent-dark)' }}>
                    {snapAvgAcc}
                  </div>
                  <div className="kpi-lbl">Avg Accuracy</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-val">{snapBest}</div>
                  <div className="kpi-lbl">Best Score</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-val">{snapAvgPct}</div>
                  <div className="kpi-lbl">Avg Score %</div>
                </div>
              </div>
            </div>

            <div className="side-card">
              <div className="side-title">
                <span>Filters</span>
                <button
                  className="reset-link"
                  type="button"
                  onClick={() => {
                    setDateRange('all');
                    setTypeFilter([]);
                    setPerfFilter([]);
                    setSubjFilter([]);
                    setSearch('');
                    setSortMode('recent');
                  }}
                >
                  Reset
                </button>
              </div>

              <div className="filter-group">
                <div className="filter-group-lbl">Date Range</div>
                <div className="date-pills">
                  {[
                    { key: 'all', label: 'All Time' },
                    { key: 'today', label: 'Today' },
                    { key: '7d', label: 'Last 7 Days' },
                    { key: '30d', label: 'Last 30 Days' },
                  ].map((r) => (
                    <button
                      key={r.key}
                      type="button"
                      className={`date-pill ${dateRange === r.key ? 'active' : ''}`}
                      onClick={() => setDateRange(r.key)}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="filter-group">
                <div className="filter-group-lbl">Test Type</div>
                <div className="check-list">
                  <label className="check-item">
                    <span>
                      <input type="checkbox" checked={typeFilter.includes('mock_pyq')} onChange={() => toggle(setTypeFilter, 'mock_pyq')} />{' '}
                      Mock / Full Tests
                    </span>
                    <span className="check-count">{typeCounts.mock_pyq}</span>
                  </label>
                  <label className="check-item">
                    <span>
                      <input type="checkbox" checked={typeFilter.includes('topic_practice')} onChange={() => toggle(setTypeFilter, 'topic_practice')} />{' '}
                      Topic / Practice
                    </span>
                    <span className="check-count">{typeCounts.topic_practice}</span>
                  </label>
                </div>
              </div>

              <div className="filter-group">
                <div className="filter-group-lbl">Performance</div>
                <div className="check-list">
                  {[
                    { key: 'high', label: 'Strong (≥ 70%)' },
                    { key: 'mid', label: 'Moderate (50–69%)' },
                    { key: 'low', label: 'Needs Work (< 50%)' },
                  ].map((p) => (
                    <label key={p.key} className="check-item">
                      <span>
                        <input type="checkbox" checked={perfFilter.includes(p.key)} onChange={() => toggle(setPerfFilter, p.key)} /> {p.label}
                      </span>
                      <span className="check-count">{perfCounts[p.key]}</span>
                    </label>
                  ))}
                </div>
              </div>

              {Object.keys(subjCounts).length > 0 && (
                <div className="filter-group">
                  <div className="filter-group-lbl">Subject</div>
                  <div className="check-list">
                    {Object.entries(subjCounts)
                      .sort((a, b) => b[1] - a[1])
                      .map(([subj, cnt]) => (
                        <label key={subj} className="check-item">
                          <span>
                            <input type="checkbox" checked={subjFilter.includes(subj)} onChange={() => toggle(setSubjFilter, subj)} /> {subj}
                          </span>
                          <span className="check-count">{cnt}</span>
                        </label>
                      ))}
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
