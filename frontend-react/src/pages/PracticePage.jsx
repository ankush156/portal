import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { apiFetch } from '../lib/api';

function getAcc(s) {
  if (!s.totalQuestions || s.correctCount == null) return 0;
  return Math.round((s.correctCount / s.totalQuestions) * 100);
}

function getTier(acc) {
  if (acc >= 70) return { key: 'high', color: 'var(--accent)', bg: 'var(--accent-soft)', text: 'var(--accent-dark)' };
  if (acc >= 40) return { key: 'mid', color: 'var(--amber)', bg: 'var(--amber-soft)', text: 'var(--amber)' };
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

function fmtTime(sec) {
  if (!sec) return '0s';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function PracticePage() {
  const [subjectId, setSubjectId] = useState('');
  const [subSubjectId, setSubSubjectId] = useState('');
  const [topicId, setTopicId] = useState('');
  const [subTopicId, setSubTopicId] = useState('');
  const [generating, setGenerating] = useState(false);

  const [search, setSearch] = useState('');
  const [snapshotPeriod, setSnapshotPeriod] = useState('month');
  const [subjFilter, setSubjFilter] = useState([]);
  const [accFilter, setAccFilter] = useState([]);

  const { data: hierarchy } = useQuery({
    queryKey: ['hierarchy'],
    queryFn: () => apiFetch('/api/hierarchy'),
    staleTime: 300_000,
  });

  const { data: sessionsData, isLoading } = useQuery({
    queryKey: ['practice-sessions'],
    queryFn: () => apiFetch('/api/practice/sessions'),
    staleTime: 60_000,
  });

  const subjects = hierarchy?.subjects || [];
  const subSubjects = (hierarchy?.subSubjects || []).filter((s) => s.subjectId === Number(subjectId));
  const topics = (hierarchy?.topics || []).filter((t) => t.subSubjectId === Number(subSubjectId));
  const subTopics = (hierarchy?.subTopics || []).filter((st) => st.topicId === Number(topicId));
  const sessions = sessionsData?.sessions || [];

  const toggle = (setter, val) =>
    setter((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));

  async function handleStart() {
    if (!subjectId && !subSubjectId && !topicId && !subTopicId) {
      alert('Please select at least one level from the hierarchy.');
      return;
    }
    setGenerating(true);
    try {
      const data = await apiFetch('/api/practice/generate', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: subjectId ? Number(subjectId) : null,
          subSubjectId: subSubjectId ? Number(subSubjectId) : null,
          topicId: topicId ? Number(topicId) : null,
          subTopicId: subTopicId ? Number(subTopicId) : null,
        }),
      });
      if (!data.questions?.length) {
        alert('No questions found for this selection.');
        return;
      }
      sessionStorage.setItem('practiceQuestions', JSON.stringify(data.questions));
      window.location.href = `/practice/session/${data.sessionId}`;
    } catch (err) {
      alert(err.message);
    } finally {
      setGenerating(false);
    }
  }

  const maxSnapDays = snapshotPeriod === 'day' ? 0 : snapshotPeriod === 'week' ? 7 : 30;
  const snapItems = sessions.filter((s) => getDaysAgo(s.startedAt) <= maxSnapDays);
  const snapQs = snapItems.reduce((sum, s) => sum + (Number(s.totalQuestions) || 0), 0);
  const snapTimeMin = Math.round(snapItems.reduce((sum, s) => sum + (Number(s.totalTimeSeconds) || 0), 0) / 60);
  const snapAcc = snapItems.length
    ? `${Math.round(snapItems.reduce((sum, s) => sum + getAcc(s), 0) / snapItems.length)}%`
    : '--';

  const subjCounts = {};
  const accCounts = { high: 0, mid: 0, low: 0 };
  sessions.forEach((s) => {
    const subj = s.subjectName || 'Mixed / Custom';
    subjCounts[subj] = (subjCounts[subj] || 0) + 1;
    accCounts[getTier(getAcc(s)).key] += 1;
  });

  const filtered = sessions.filter((s) => {
    const subj = s.subjectName || 'Mixed / Custom';
    if (search && !subj.toLowerCase().includes(search.toLowerCase())) return false;
    if (subjFilter.length && !subjFilter.includes(subj)) return false;
    if (accFilter.length && !accFilter.includes(getTier(getAcc(s)).key)) return false;
    return true;
  });

  const selectStyle = {
    width: '100%',
    padding: '9px 11px',
    borderRadius: 9,
    border: '1px solid var(--border)',
    background: 'var(--surface-soft)',
    color: 'var(--ink)',
    fontSize: 13,
    fontWeight: 500,
  };

  return (
    <div className="page-shell">
      <section className="top-card">
        <div className="header-row">
          <div className="header-title">
            <h1>Practice Mode</h1>
            <p>Continuous untimed practice sessions — results tracked separately from tests</p>
          </div>
          <button className="btn btn-primary" type="button" disabled={generating} onClick={handleStart}>
            {generating ? 'Generating...' : 'Start Practice (25 Qs) →'}
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 12,
            paddingTop: 14,
            borderTop: '1px solid var(--border)',
          }}
        >
          <div>
            <div className="filter-group-lbl">Subject</div>
            <select
              style={selectStyle}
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

          <div>
            <div className="filter-group-lbl">Sub Subject</div>
            <select
              style={selectStyle}
              value={subSubjectId}
              disabled={subSubjects.length === 0}
              onChange={(e) => {
                setSubSubjectId(e.target.value);
                setTopicId('');
                setSubTopicId('');
              }}
            >
              <option value="">Select sub subject</option>
              {subSubjects.map((s) => (
                <option key={s.subSubjectId} value={s.subSubjectId}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="filter-group-lbl">Topic</div>
            <select
              style={selectStyle}
              value={topicId}
              disabled={topics.length === 0}
              onChange={(e) => {
                setTopicId(e.target.value);
                setSubTopicId('');
              }}
            >
              <option value="">Select topic</option>
              {topics.map((t) => (
                <option key={t.topicId} value={t.topicId}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="filter-group-lbl">Sub Topic</div>
            <select
              style={selectStyle}
              value={subTopicId}
              disabled={subTopics.length === 0}
              onChange={(e) => setSubTopicId(e.target.value)}
            >
              <option value="">Select sub topic</option>
              {subTopics.map((st) => (
                <option key={st.subTopicId} value={st.subTopicId}>
                  {st.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <div className="body-grid">
        <div className="list-col">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <h2 style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-2)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Recent Practice Sessions
            </h2>
            <div className="search-box">
              <Search size={14} className="search-icon" />
              <input
                type="text"
                placeholder="Filter by subject..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          {isLoading ? (
            <div className="empty-state">Loading past sessions...</div>
          ) : filtered.length === 0 ? (
            <div className="empty-state">No recent practice sessions found.</div>
          ) : (
            filtered.map((s) => {
              const acc = getAcc(s);
              const tier = getTier(acc);
              const dateStr = s.startedAt
                ? new Date(s.startedAt).toLocaleString([], {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'Unknown Date';
              return (
                <article
                  key={s.sessionId}
                  className="side-card"
                  style={{ borderLeft: `4px solid ${tier.color}`, display: 'flex', flexDirection: 'column', gap: 10 }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            padding: '2px 9px',
                            borderRadius: 999,
                            background: 'var(--indigo-soft)',
                            color: 'var(--indigo)',
                          }}
                        >
                          {s.subjectName || 'Mixed / Custom'}
                        </span>
                        <span style={{ fontSize: 12, color: 'var(--ink-3)' }}>{dateStr}</span>
                      </div>
                      <div style={{ display: 'flex', gap: 14, fontSize: 13, fontWeight: 600 }}>
                        <span>{s.totalQuestions} Questions</span>
                        <span>{s.correctCount ?? '-'} Correct</span>
                        <span>{fmtTime(s.totalTimeSeconds)} Time</span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                      <span
                        style={{
                          fontFamily: "'JetBrains Mono', monospace",
                          fontSize: 12,
                          fontWeight: 700,
                          padding: '4px 10px',
                          borderRadius: 7,
                          background: tier.bg,
                          color: tier.text,
                        }}
                      >
                        {acc}% Acc
                      </span>
                      <a className="btn btn-primary" href={`/practice/session/${s.sessionId}?mode=analysis`}>
                        Review →
                      </a>
                    </div>
                  </div>
                  <div style={{ width: '100%', height: 4, background: 'var(--surface-soft)', borderRadius: 999, overflow: 'hidden' }}>
                    <div style={{ width: `${acc}%`, height: '100%', background: tier.color }} />
                  </div>
                </article>
              );
            })
          )}
        </div>

        <aside className="right-col">
          <div className="side-card">
            <div className="side-title">
              <span>Practice Snapshot</span>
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
                { label: 'Sessions', value: snapItems.length },
                { label: 'Questions', value: snapQs },
                { label: 'Avg Accuracy', value: snapAcc, accent: true },
                { label: 'Time Spent', value: `${snapTimeMin}m` },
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
                  setSubjFilter([]);
                  setAccFilter([]);
                  setSearch('');
                }}
                style={{ background: 'none', border: 'none', color: 'var(--accent-dark)', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}
              >
                Reset
              </button>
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

            <div className="filter-group">
              <div className="filter-group-lbl">Accuracy</div>
              <div className="check-list">
                {[
                  { key: 'high', label: 'Strong (≥ 70%)' },
                  { key: 'mid', label: 'Moderate (40–69%)' },
                  { key: 'low', label: 'Needs Work (< 40%)' },
                ].map((a) => (
                  <label key={a.key} className="check-item">
                    <span>
                      <input type="checkbox" checked={accFilter.includes(a.key)} onChange={() => toggle(setAccFilter, a.key)} />
                      {a.label}
                    </span>
                    <span className="check-count">{accCounts[a.key]}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
