import {Instructions} from './PyqSetup';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import '../styles/practice.css';

function getAccPct(s) {
  if (!s.totalQuestions || s.correctCount === null || s.correctCount === undefined) return 0;
  return Math.round((s.correctCount / s.totalQuestions) * 100);
}

function getTier(acc) {
  if (acc >= 70) return { key: 'high', cls: '' };
  if (acc >= 40) return { key: 'mid', cls: 'tier-mid' };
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

function fmtTime(sec) {
  if (!sec) return '0s';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function PracticePage() {
  const navigate = useNavigate();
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
    staleTime: 30 * 60_000,
  });

  const { data: sessionsData, isLoading } = useQuery({
    queryKey: ['practice-sessions'],
    queryFn: () => apiFetch('/api/practice/sessions'),
    staleTime: 5 * 60_000,
  });

  const subjects = hierarchy?.subjects || [];
  const subSubjects = (hierarchy?.subSubjects || []).filter((s) => s.subjectId === Number(subjectId));
  const topics = (hierarchy?.topics || []).filter((t) => t.subSubjectId === Number(subSubjectId));
  const subTopics = (hierarchy?.subTopics || []).filter((st) => st.topicId === Number(topicId));
  const allSessions = sessionsData?.sessions || [];

  const toggle = (setter, val) =>
    setter((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));

  const [setup,setSetup]=useState(false);
  function handleStart() {
    if (!subjectId && !subSubjectId && !topicId && !subTopicId) {
      alert('Please select at least one level from the hierarchy.');
      return;
    }
    setSetup(true);
  }
  async function generate(){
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
        throw new Error('No questions found for this selection.');
      }
      sessionStorage.setItem('practiceQuestions', JSON.stringify(data.questions));
      navigate(`/practice/session/${data.sessionId}`, { state: { questions: data.questions, begun:true } });
    } finally {
      setGenerating(false);
    }
  }

  const maxSnapDays = snapshotPeriod === 'day' ? 0 : snapshotPeriod === 'week' ? 7 : 30;
  const snapItems = allSessions.filter((s) => getDaysAgo(s.startedAt) <= maxSnapDays);
  const snapQs = snapItems.reduce((a, b) => a + (Number(b.totalQuestions) || 0), 0);
  const snapTimeMin = Math.round(snapItems.reduce((a, b) => a + (Number(b.totalTimeSeconds) || 0), 0) / 60);
  const snapAcc = snapItems.length
    ? `${Math.round(snapItems.reduce((a, b) => a + getAccPct(b), 0) / snapItems.length)}%`
    : '--';

  const subjCounts = {};
  const accCounts = { high: 0, mid: 0, low: 0 };
  allSessions.forEach((s) => {
    const subj = s.subjectName || 'Mixed / Custom';
    subjCounts[subj] = (subjCounts[subj] || 0) + 1;
    accCounts[getTier(getAccPct(s)).key] += 1;
  });

  const filtered = allSessions.filter((s) => {
    const subj = s.subjectName || 'Mixed / Custom';
    if (search.trim() && !subj.toLowerCase().includes(search.trim().toLowerCase())) return false;
    if (subjFilter.length && !subjFilter.includes(subj)) return false;
    if (accFilter.length && !accFilter.includes(getTier(getAccPct(s)).key)) return false;
    return true;
  });

  if(setup)return <Instructions data={{title:'Practice',practice:true,parts:[{name:'Selected topics',count:25,marks:0}],upTo:true}} onBegin={generate} onBack={()=>setSetup(false)}/>;
  return (
    <div className="page-practice">
      <div className="practice-shell" style={{ padding: '28px 28px 64px' }}>
        <section className="top-card">
          <div className="header-row">
            <div className="header-title">
              <h1>Practice Mode</h1>
              <p>Continuous untimed practice sessions — results tracked separately from tests</p>
            </div>
          </div>

          <div className="selector-grid">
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
              <select id="sub-topic" value={subTopicId} disabled={!subTopics.length} onChange={(e) => setSubTopicId(e.target.value)}>
                <option value="">{subTopics.length ? 'Choose sub topic' : 'Select sub topic'}</option>
                {subTopics.map((st) => (
                  <option key={st.subTopicId} value={st.subTopicId}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="launch-bar">
            <span className="batch-hint">25 questions per continuous batch</span>
            <button className="start-practice-btn" type="button" disabled={generating} onClick={handleStart}>
              {generating ? 'Generating...' : 'Start Practice (25 Qs) →'}
            </button>
          </div>
        </section>

        <div className="body-grid">
          <div className="list-col">
            <div className="list-head">
              <h2>Recent Practice Sessions</h2>
              <div className="search-box">
                <span className="search-icon">🔍</span>
                <input
                  type="text"
                  placeholder="Filter by subject..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>

            <div className="cards-stack">
              {isLoading ? (
                <div className="empty-state">Loading past sessions...</div>
              ) : !filtered.length ? (
                <div className="empty-state">No recent practice sessions found.</div>
              ) : (
                filtered.map((session) => {
                  const subj = session.subjectName || 'Mixed / Custom';
                  const acc = getAccPct(session);
                  const tier = getTier(acc);
                  const dateStr = session.startedAt
                    ? new Date(session.startedAt).toLocaleString([], {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : 'Unknown Date';
                  const correct = session.correctCount !== null && session.correctCount !== undefined ? session.correctCount : '-';

                  return (
                    <article key={session.sessionId} className={`session-card ${tier.cls}`.trim()}>
                      <div className="card-top">
                        <div className="session-main">
                          <div className="session-badges">
                            <span className="subj-badge">{subj}</span>
                            <span className="date-text">{dateStr}</span>
                          </div>
                          <div className="session-stats">
                            <div>
                              {session.totalQuestions} <span>Questions</span>
                            </div>
                            <div>
                              {correct} <span>Correct</span>
                            </div>
                            <div>
                              {fmtTime(session.totalTimeSeconds)} <span>Time</span>
                            </div>
                          </div>
                        </div>
                        <div className="card-right">
                          <span className="acc-pill">{acc}% Acc</span>
                          <Link className="btn btn-review" to={`/practice/session/${encodeURIComponent(session.sessionId)}?mode=analysis`}>
                            Review →
                          </Link>
                        </div>
                      </div>
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${acc}%` }} />
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </div>

          <aside className="right-col">
            <div className="side-card">
              <div className="side-title">
                <span>Practice Snapshot</span>
                <select className="snapshot-select" value={snapshotPeriod} onChange={(e) => setSnapshotPeriod(e.target.value)}>
                  <option value="day">Today</option>
                  <option value="week">This Week</option>
                  <option value="month">This Month</option>
                </select>
              </div>
              <div className="kpi-grid">
                <div className="kpi-box">
                  <div className="kpi-val">{snapItems.length}</div>
                  <div className="kpi-lbl">Sessions</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-val">{snapQs}</div>
                  <div className="kpi-lbl">Questions</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-val" style={{ color: 'var(--accent-dark)' }}>
                    {snapAcc}
                  </div>
                  <div className="kpi-lbl">Avg Accuracy</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-val">{snapTimeMin}m</div>
                  <div className="kpi-lbl">Time Spent</div>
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
                    setSubjFilter([]);
                    setAccFilter([]);
                    setSearch('');
                  }}
                >
                  Reset
                </button>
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
                        <input type="checkbox" checked={accFilter.includes(a.key)} onChange={() => toggle(setAccFilter, a.key)} /> {a.label}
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
    </div>
  );
}
