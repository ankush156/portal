import {MockAccess,MockInvite} from './MockAccess';
import {Pencil,Users} from 'lucide-react';
import MockUpload from './MockUpload';
import {TestSkeleton} from './PyqSetup';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import '../styles/mock_tests.css';

const SUBJECT_EMOJIS = {
  english: '📝',
  maths: '🔢',
  math: '🔢',
  'quantitative aptitude': '🔢',
  science: '🔬',
  history: '📜',
  geography: '🌍',
  physics: '⚛️',
  chemistry: '🧪',
  biology: '🧬',
  reasoning: '🧠',
  gk: '🌐',
  'general awareness': '🌍',
  computer: '💻',
  'computer science': '💻',
};

function getEmoji(subject) {
  return SUBJECT_EMOJIS[(subject || '').toLowerCase()] || '📋';
}

function getLengthBucket(q) {
  const num = Number(q) || 0;
  if (num <= 25) return 'short';
  if (num <= 50) return 'medium';
  return 'long';
}

export function MockTestsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [activeSubject, setActiveSubject] = useState('All');
  const [activeCategory, setActiveCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState('default');
  const [statusFilter, setStatusFilter] = useState([]);
  const [lenFilter, setLenFilter] = useState([]);

  const [panelOpen, setPanelOpen] = useState(false);

  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['mock-tests'],
    queryFn: () => apiFetch('/api/mock-tests'),
    staleTime: 0, refetchInterval: 30000,
  });

  const allTests = data?.mock_tests || [];
  const [drawer,setDrawer]=useState(null);
  const [invite,setInvite]=useState(()=>new URLSearchParams(window.location.hash.slice(1)).get('mockInvite'));
  const collections=data?.collections||[];
  const byId=new Map(collections.map(c=>[c.id,c]));
  const current=byId.get(activeSubject);
  const refresh=(reset=false)=>{
    if(reset){setActiveSubject('All');setActiveCategory('All')}
    queryClient.invalidateQueries({queryKey:['mock-tests']});
    queryClient.invalidateQueries({queryKey:['user-attempts']});
  };
  const subjList = !current ? allTests : allTests.filter(t=>t.collection_id===activeSubject);
  const catCounts = {};
  subjList.forEach((t) => {
    catCounts[t.category] = (catCounts[t.category] || 0) + 1;
  });

  const done = subjList.filter((t) => (t.attempt_count || 0) > 0).length;
  const pending = subjList.length - done;
  const pct = subjList.length ? Math.round((done / subjList.length) * 100) : 0;

  const toggle = (setter, val) =>
    setter((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));

  let filtered = subjList.filter((t) => {
    if (activeCategory !== 'All' && t.category !== activeCategory) return false;
    if (
      search.trim() &&
      !(t.mock_name || '').toLowerCase().includes(search.trim().toLowerCase()) &&
      !(t.category || '').toLowerCase().includes(search.trim().toLowerCase())
    ) {
      return false;
    }
    const st = (t.attempt_count || 0) > 0 ? 'attempted' : 'pending';
    if (statusFilter.length && !statusFilter.includes(st)) return false;
    if (lenFilter.length && !lenFilter.includes(getLengthBucket(t.total_questions))) return false;
    return true;
  });

  if (sortMode === 'unattempted') filtered = [...filtered].sort((a, b) => (a.attempt_count || 0) - (b.attempt_count || 0));
  else if (sortMode === 'qs_desc') filtered = [...filtered].sort((a, b) => (b.total_questions || 0) - (a.total_questions || 0));
  else if (sortMode === 'qs_asc') filtered = [...filtered].sort((a, b) => (a.total_questions || 0) - (b.total_questions || 0));

  const [launching,setLaunching]=useState(false);
  async function handleStart(t, isReattempt) {
    if (isReattempt && !window.confirm('Are you sure you want to start a new reattempt for this mock test?')) return;
    try {
      setLaunching(true);
      const res = await apiFetch(`/api/mock-tests/${t.mock_test_id}/start`, { method: 'POST' });
      if (res.test_id) {
        navigate(`/tests/${res.test_id}?attemptNo=${res.next_attempt_no || 1}`);
      }
    } catch (err) {
      alert(err.message);
    } finally {setLaunching(false)}
  }

  async function confirmDeleteMock() {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/mock-tests/${pendingDelete.mock_test_id}`, { method: 'DELETE' });
      setPendingDelete(null);
      queryClient.invalidateQueries({ queryKey: ['mock-tests'] });
    } catch (err) {
      alert(err.message || 'Failed to delete mock test.');
    } finally {
      setDeleting(false);
    }
  }


  if(launching)return <TestSkeleton/>;
  return (
    <div className="page-mock-tests">
      <div className="mock-shell" style={{ padding: '28px 28px 64px' }}>
        <section className="top-card">
          <div className="header-row">
            <div className="header-title">
              <h1>Mock Tests</h1>
              <p>Browse subject-wise custom mocks or upload your own JSON test set</p>
            </div>
            <div className="header-actions">
              <div className="search-box">
                <span className="search-icon">🔍</span>
                <input
                  type="text"
                  placeholder="Search mock tests..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <button
                className="add-btn"
                type="button"
                onClick={() => setPanelOpen(true)}
              >
                + Add Mock Test
              </button>
            </div>
          </div>
        </section>

        {/* Separate Square Subject Tiles Row */}
        <div className="subject-tiles-row">
          <button
            type="button"
            className={`subj-tile ${!current ? 'active' : ''}`}
            onClick={() => {
              setActiveSubject('All');
              setActiveCategory('All');
            }}
          >
            <span className="tile-icon">📚</span>
            <span className="tile-name">All Subjects</span>
            <span className="tile-count">
              {allTests.length} {allTests.length === 1 ? 'test' : 'tests'}
            </span>
          </button>
          {collections.map(c=>{
            const count=allTests.filter(t=>t.collection_id===c.id).length;
            const title=c.role==='member'?'View collaborators':'Manage access';
            return <div className="ma-tile" key={c.id}>
              <button type="button" className={'subj-tile '+(activeSubject===c.id?'active':'')}
                onClick={()=>{setActiveSubject(c.id);setActiveCategory('All')}}>
                <span className="tile-icon">{getEmoji(c.subject_name)}</span>
                <span className="tile-name">{c.subject_name}</span>
                <small>{c.role==='owner'?'You':'By '+(c.username||c.name)}</small>
                <span className="tile-count">{count} {count===1?'test':'tests'}</span>
              </button>
              <button className="ma-edit" title={title} aria-label={title+' · '+c.subject_name+' · '+c.username}
                onClick={()=>{setActiveSubject(c.id);setActiveCategory('All');setDrawer({...c,count})}}>
                {c.role==='member'?<Users size={16}/>:<Pencil size={16}/>}
              </button>
            </div>
          })}
        </div>

        <div className="body-grid">
          <div className="list-col">
            <div className="subbar">
              <div className="cat-tabs">
                <button
                  type="button"
                  className={`cat-tab ${activeCategory === 'All' ? 'active' : ''}`}
                  onClick={() => setActiveCategory('All')}
                >
                  All ({subjList.length})
                </button>
                {Object.entries(catCounts).map(([cat, cnt]) => (
                  <button
                    key={cat}
                    type="button"
                    className={`cat-tab ${activeCategory === cat ? 'active' : ''}`}
                    onClick={() => setActiveCategory(cat)}
                  >
                    {cat} ({cnt})
                  </button>
                ))}
              </div>
              <select className="sort-select" value={sortMode} onChange={(e) => setSortMode(e.target.value)}>
                <option value="default">Default Order</option>
                <option value="unattempted">Unattempted First</option>
                <option value="qs_desc">Most Questions</option>
                <option value="qs_asc">Fewest Questions</option>
              </select>
            </div>

            {isLoading ? (
              <div className="empty-state">Loading mock tests...</div>
            ) : !allTests.length ? (
              <div className="empty-state">
                <div className="empty-icon">📋</div>
                <div className="empty-title">No mock tests yet</div>
                <div className="empty-sub">Click &quot;+ Add Mock Test&quot; to upload your first JSON mock test.</div>
              </div>
            ) : !filtered.length ? (
              <div className="empty-state">No mock tests match your current filters.</div>
            ) : (
              <div className="cards-stack">
                {filtered.map((t) => {
                  const hasAttempt = (t.attempt_count || 0) > 0;
                  const maxMarks = Math.max(1, (Number(t.total_questions) || 1) * 2);
                  const hasLastStats = hasAttempt && t.latest_score !== null && t.latest_score !== undefined;
                  const lastScore = hasLastStats ? Number(t.latest_score) : 0;
                  const lastAcc = t.latest_accuracy !== null && t.latest_accuracy !== undefined ? Number(t.latest_accuracy) : 0;
                  const lastAnswered = t.latest_answered_count ?? 0;
                  const accCls = lastAcc >= 75 ? '' : lastAcc >= 50 ? 'mid' : 'low';
                  const scorePct = Math.min(100, Math.max(0, Math.round((lastScore / maxMarks) * 100)));
                  const lastDateStr = t.latest_started_at
                    ? new Date(t.latest_started_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
                    : '';

                  return (
                    <article key={t.mock_test_id} className={`mock-card ${hasAttempt ? 'attempted' : ''}`.trim()}>
                      <div className="mock-top">
                        <div className="mock-info">
                          <div className="mock-title">{t.mock_name}</div>
                          {!current&&byId.get(t.collection_id)?.role!=='owner'&&<small>By {byId.get(t.collection_id)?.username}</small>}
                          <div className="mock-meta">
                            <span className="cat-badge">{t.category}</span>
                            <span>📄 {t.total_questions} Questions</span>
                            <span className={`status-pill ${hasAttempt ? 'done' : ''}`}>
                              {hasAttempt ? `✓ ${t.attempt_count} attempt${t.attempt_count > 1 ? 's' : ''}` : 'Not attempted'}
                            </span>
                          </div>
                        </div>
                        <div className="mock-actions">
                          {hasAttempt ? (
                            <>
                              <button type="button" className="btn btn-reattempt" onClick={() => handleStart(t, true)}>
                                Reattempt →
                              </button>
                              {t.latest_attempt_id && (
                                <Link className="btn" to={`/analysis/${t.latest_attempt_id}`}>
                                  Analysis
                                </Link>
                              )}
                            </>
                          ) : (
                            <button type="button" className="btn btn-primary" onClick={() => handleStart(t, false)}>
                              Attempt →
                            </button>
                          )}
                          {['owner','admin'].includes(byId.get(t.collection_id)?.role)&&<button type="button" className="btn btn-del" title="Delete mock test" onClick={() => setPendingDelete(t)}>
                            🗑
                          </button>}
                        </div>
                      </div>

                      {hasLastStats && (
                        <div className="last-attempt-bar">
                          <div className="la-metrics">
                            <span className="la-stat">
                              <span>Score</span>
                              <strong>
                                {lastScore}/{maxMarks}
                              </strong>
                              <span className="la-mini-track">
                                <span className="la-mini-fill" style={{ width: `${scorePct}%` }} />
                              </span>
                            </span>
                            <span className="la-stat">
                              <span>Attempted</span>{' '}
                              <strong>
                                {lastAnswered}/{t.total_questions}
                              </strong>
                            </span>
                            <span className={`la-acc ${accCls}`.trim()}>{lastAcc.toFixed(1)}% Acc</span>
                          </div>
                          {lastDateStr && <span className="la-date">🕒 {lastDateStr}</span>}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <aside className="right-col">
            <div className="side-card">
              <div className="side-title">Mock Progress</div>
              <div className="kpi-grid">
                <div className="kpi-box">
                  <div className="kpi-val">{subjList.length}</div>
                  <div className="kpi-lbl">Total Mocks</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-val" style={{ color: 'var(--accent-dark)' }}>
                    {done}
                  </div>
                  <div className="kpi-lbl">Attempted</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-val">{pending}</div>
                  <div className="kpi-lbl">Pending</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-val">{pct}%</div>
                  <div className="kpi-lbl">Completion</div>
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
                    setStatusFilter([]);
                    setLenFilter([]);
                    setSearch('');
                    setSortMode('default');
                    setActiveCategory('All');
                  }}
                >
                  Reset
                </button>
              </div>

              <div className="filter-group">
                <div className="filter-group-lbl">Attempt Status</div>
                <div className="check-list">
                  <label className="check-item">
                    <span>
                      <input type="checkbox" checked={statusFilter.includes('attempted')} onChange={() => toggle(setStatusFilter, 'attempted')} />{' '}
                      Attempted
                    </span>
                    <span className="check-count">{done}</span>
                  </label>
                  <label className="check-item">
                    <span>
                      <input type="checkbox" checked={statusFilter.includes('pending')} onChange={() => toggle(setStatusFilter, 'pending')} />{' '}
                      Not Attempted
                    </span>
                    <span className="check-count">{pending}</span>
                  </label>
                </div>
              </div>

              <div className="filter-group">
                <div className="filter-group-lbl">Test Length</div>
                <div className="check-list">
                  {[
                    { key: 'short', label: 'Short (≤ 25 Qs)' },
                    { key: 'medium', label: 'Medium (26–50 Qs)' },
                    { key: 'long', label: 'Long (> 50 Qs)' },
                  ].map((l) => (
                    <label key={l.key} className="check-item">
                      <span>
                        <input type="checkbox" checked={lenFilter.includes(l.key)} onChange={() => toggle(setLenFilter, l.key)} /> {l.label}
                      </span>
                      <span className="check-count">{subjList.filter((t) => getLengthBucket(t.total_questions) === l.key).length}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {drawer&&<MockAccess item={drawer} close={()=>setDrawer(null)} refresh={refresh}/>}
      {invite&&<MockInvite token={invite} finish={id=>{
        setInvite(null);navigate('/mock-tests',{replace:true});
        if(id){setActiveSubject(id);setActiveCategory('All');refresh()}
      }}/>}
      {panelOpen&&<MockUpload collections={collections} initial={current?.role==='admin'?current.id:''} existing={allTests} close={()=>setPanelOpen(false)} refresh={()=>queryClient.invalidateQueries({queryKey:['mock-tests']})}/>}

      {pendingDelete && (
        <div className="confirm-overlay open">
          <div className="confirm-box">
            <div className="confirm-title">Delete Mock Test?</div>
            <div className="confirm-sub">
              “{pendingDelete.mock_name}” will be removed for everyone. Previous results will be preserved.
            </div>
            <div className="confirm-actions">
              <button className="btn" type="button" onClick={() => setPendingDelete(null)}>
                Cancel
              </button>
              <button className="btn btn-danger" type="button" disabled={deleting} onClick={confirmDeleteMock}>
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
