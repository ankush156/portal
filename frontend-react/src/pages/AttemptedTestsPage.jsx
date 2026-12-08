import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { apiFetch } from '../lib/api';

function getTitle(a) {
  if (a.mockName) return a.mockName;
  const parts = [];
  if (a.subjectName) parts.push(a.subjectName);
  if (a.subSubjectName) parts.push(a.subSubjectName);
  if (a.topicName) parts.push(`(${a.topicName})`);
  return parts.length ? parts.join(' - ') : 'Practice Test';
}

function getTier(acc) {
  const val = Number(acc) || 0;
  if (val >= 70) return { key: 'high', color: 'var(--accent)', bg: 'var(--accent-soft)', text: 'var(--accent-dark)' };
  if (val >= 50) return { key: 'mid', color: 'var(--amber)', bg: 'var(--amber-soft)', text: 'var(--amber)' };
  return { key: 'low', color: 'var(--rose)', bg: 'var(--rose-soft)', text: 'var(--rose)' };
}

function getDaysAgo(startedAt) {
  if (!startedAt) return 999;
  const d = new Date(startedAt);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfItem = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.max(0, Math.round((startOfToday - startOfItem) / 86400000));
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

  const { data, isLoading } = useQuery({
    queryKey: ['user-attempts'],
    queryFn: () => apiFetch('/api/user/attempts?offset=0&limit=100'),
    staleTime: 60_000,
  });

  const attempts = data?.attempts || [];

  const toggle = (setter, val) =>
    setter((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));

  // Snapshot stats
  const maxSnapDays = snapshotPeriod === 'day' ? 0 : snapshotPeriod === 'week' ? 7 : 30;
  const snapItems = attempts.filter((a) => getDaysAgo(a.startedAt) <= maxSnapDays);
  const snapAvgAcc = snapItems.length
    ? `${(snapItems.reduce((s, a) => s + (Number(a.accuracy) || 0), 0) / snapItems.length).toFixed(1)}%`
    : '--';
  const snapBest = snapItems.length ? Math.max(...snapItems.map((a) => Number(a.score) || 0)) : '--';
  const snapAvgPct = snapItems.length
    ? `${(
        snapItems.reduce((s, a) => {
          const maxM = Math.max(1, (Number(a.totalQuestions) || 1) * 2);
          return s + ((Number(a.score) || 0) / maxM) * 100;
        }, 0) / snapItems.length
      ).toFixed(1)}%`
    : '--';

  // Filter counts
  const subjCounts = {};
  const typeCounts = { mock_pyq: 0, topic_practice: 0 };
  const perfCounts = { high: 0, mid: 0, low: 0 };
  attempts.forEach((a) => {
    typeCounts[a.mockName ? 'mock_pyq' : 'topic_practice'] += 1;
    perfCounts[getTier(a.accuracy).key] += 1;
    const subj = a.mockName ? 'Mock / Full Paper' : (a.subjectName || 'Other');
    subjCounts[subj] = (subjCounts[subj] || 0) + 1;
  });

  let filtered = attempts.filter((a) => {
    const days = getDaysAgo(a.startedAt);
    if (dateRange === 'today' && days > 0) return false;
    if (dateRange === '7d' && days > 7) return false;
    if (dateRange === '30d' && days > 30) return false;
    if (search && !getTitle(a).toLowerCase().includes(search.toLowerCase())) return false;
    const tType = a.mockName ? 'mock_pyq' : 'topic_practice';
    if (typeFilter.length && !typeFilter.includes(tType)) return false;
    if (perfFilter.length && !perfFilter.includes(getTier(a.accuracy).key)) return false;
    const subj = a.mockName ? 'Mock / Full Paper' : (a.subjectName || 'Other');
    if (subjFilter.length && !subjFilter.includes(subj)) return false;
    return true;
  });

  if (sortMode === 'recent') filtered = [...filtered].sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  if (sortMode === 'oldest') filtered = [...filtered].sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt));
  if (sortMode === 'low') filtered = [...filtered].sort((a, b) => (Number(a.accuracy) || 0) - (Number(b.accuracy) || 0));
  if (sortMode === 'high') {
    filtered = [...filtered].sort((a, b) => {
      const pA = (Number(a.score) || 0) / Math.max(1, (Number(a.totalQuestions) || 1) * 2);
      const pB = (Number(b.score) || 0) / Math.max(1, (Number(b.totalQuestions) || 1) * 2);
      return pB - pA;
    });
  }

  return (
    <div className="page-shell">
      <section className="top-card">
        <div className="header-row">
          <div className="header-title">
            <h1>Your Attempted Tests &amp; Quizzes</h1>
            <p>Review solutions, inspect accuracy trends, and reattempt weak topics</p>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="search-box">
              <Search size={14} className="search-icon" />
              <input
                type="text"
                placeholder="Search attempted tests..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value)}
              style={{
                padding: '8px 12px',
                borderRadius: 9,
                border: '1px solid var(--border)',
                background: 'var(--surface-soft)',
                color: 'var(--ink)',
                fontSize: 13,
                fontWeight: 500,
              }}
            >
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
          {isLoading ? (
            <div className="empty-state">Loading attempts...</div>
          ) : filtered.length === 0 ? (
            <div className="empty-state">No attempted tests match your current filters.</div>
          ) : (
            filtered.map((a) => {
              const tier = getTier(a.accuracy);
              const maxMarks = Math.max(1, (Number(a.totalQuestions) || 1) * 2);
              const pct = Math.min(100, Math.max(0, ((Number(a.score) || 0) / maxMarks) * 100)).toFixed(1);
              const dateStr = new Date(a.startedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
              return (
                <article
                  key={a.attemptId}
                  className="side-card"
                  style={{ borderLeft: `4px solid ${tier.color}`, display: 'flex', flexDirection: 'column', gap: 12 }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
                    <div>
                      <div style={{ fontSize: 12, color: 'var(--ink-3)', marginBottom: 4 }}>
                        {a.mockName ? 'Mock / Full' : 'Topic Practice'} • {dateStr} • ⏱ {fmtDuration(a.timeTaken)}
                      </div>
                      <div style={{ fontSize: 15.5, fontWeight: 700 }}>{getTitle(a)}</div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 16, fontWeight: 700 }}>
                        {a.score} <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>/ {maxMarks}</span>
                      </div>
                      <span
                        style={{
                          display: 'inline-block',
                          marginTop: 3,
                          fontFamily: "'JetBrains Mono', monospace",
                          fontSize: 11.5,
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: 6,
                          background: tier.bg,
                          color: tier.text,
                        }}
                      >
                        {(Number(a.accuracy) || 0).toFixed(1)}% Acc
                      </span>
                    </div>
                  </div>

                  <div style={{ width: '100%', height: 5, background: 'var(--surface-soft)', borderRadius: 999, overflow: 'hidden' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: tier.color }} />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                    <div style={{ display: 'flex', gap: 14, fontSize: 12.5, color: 'var(--ink-2)' }}>
                      <span>● {a.correctCount} Correct</span>
                      <span>● {a.incorrectCount} Wrong</span>
                      <span>● {a.unansweredCount} Skipped</span>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <a className="btn" href={`/tests/${a.testId}?mode=analysis&attemptId=${a.attemptId}`}>
                        Solution
                      </a>
                      <a className="btn" href={`/analysis/${a.attemptId}`}>
                        Analysis
                      </a>
                      <a
                        className="btn btn-primary"
                        href={`/tests/${a.testId}`}
                        onClick={(e) => {
                          if (!window.confirm('Are you sure you want to start a new reattempt for this test?')) {
                            e.preventDefault();
                          }
                        }}
                      >
                        Reattempt →
                      </a>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>

        <aside className="right-col">
          <div className="side-card">
            <div className="side-title">
              <span>Performance Snapshot</span>
              <select
                value={snapshotPeriod}
                onChange={(e) => setSnapshotPeriod(e.target.value)}
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  padding: '3px 8px',
                  borderRadius: 7,
                  border: '1px solid var(--border)',
                  background: 'var(--surface-soft)',
                  color: 'var(--ink-2)',
                }}
              >
                <option value="day">Today</option>
                <option value="week">This Week</option>
                <option value="month">This Month</option>
              </select>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {[
                { label: 'Attempted', value: snapItems.length },
                { label: 'Avg Accuracy', value: snapAvgAcc, accent: true },
                { label: 'Best Score', value: snapBest },
                { label: 'Avg Score %', value: snapAvgPct },
              ].map((k) => (
                <div key={k.label} style={{ background: 'var(--surface-soft)', borderRadius: 10, padding: '10px 12px' }}>
                  <div
                    style={{
                      fontFamily: "'JetBrains Mono', monospace",
                      fontSize: 17,
                      fontWeight: 700,
                      color: k.accent ? 'var(--accent-dark)' : 'var(--ink)',
                    }}
                  >
                    {k.value}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 2 }}>{k.label}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="side-card">
            <div className="side-title">
              <span>Filters</span>
              <button
                type="button"
                onClick={() => {
                  setDateRange('all');
                  setTypeFilter([]);
                  setPerfFilter([]);
                  setSubjFilter([]);
                  setSearch('');
                  setSortMode('recent');
                }}
                style={{ background: 'none', border: 'none', color: 'var(--accent-dark)', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}
              >
                Reset
              </button>
            </div>

            <div className="filter-group">
              <div className="filter-group-lbl">Date Range</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {[
                  { key: 'all', label: 'All Time' },
                  { key: 'today', label: 'Today' },
                  { key: '7d', label: 'Last 7 Days' },
                  { key: '30d', label: 'Last 30 Days' },
                ].map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    onClick={() => setDateRange(r.key)}
                    className={`pill-btn ${dateRange === r.key ? 'active' : ''}`}
                    style={{ justifyContent: 'center', fontSize: 12, padding: '6px 8px' }}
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
                    <input type="checkbox" checked={typeFilter.includes('mock_pyq')} onChange={() => toggle(setTypeFilter, 'mock_pyq')} />
                    Mock / Full Tests
                  </span>
                  <span className="check-count">{typeCounts.mock_pyq}</span>
                </label>
                <label className="check-item">
                  <span>
                    <input type="checkbox" checked={typeFilter.includes('topic_practice')} onChange={() => toggle(setTypeFilter, 'topic_practice')} />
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
                      <input type="checkbox" checked={perfFilter.includes(p.key)} onChange={() => toggle(setPerfFilter, p.key)} />
                      {p.label}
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
                  {Object.entries(subjCounts).map(([subj, cnt]) => (
                    <label key={subj} className="check-item">
                      <span>
                        <input type="checkbox" checked={subjFilter.includes(subj)} onChange={() => toggle(setSubjFilter, subj)} />
                        {subj}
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
  );
}
