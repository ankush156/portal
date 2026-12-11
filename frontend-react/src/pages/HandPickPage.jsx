import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import '../styles/hand_pick.css';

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
};

function getEmoji(subject) {
  return SUBJECT_EMOJIS[(subject || '').toLowerCase()] || '✍️';
}

function getSizeBucket(q) {
  const num = Number(q) || 0;
  if (num === 0) return 'empty';
  if (num <= 20) return 'small';
  if (num <= 40) return 'medium';
  return 'large';
}

export function HandPickPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [activeSubject, setActiveSubject] = useState('All');
  const [activeCategory, setActiveCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState('default');
  const [sizeFilter, setSizeFilter] = useState([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('');
  const [modalError, setModalError] = useState('');
  const [creating, setCreating] = useState(false);

  const [pendingDelete, setPendingDelete] = useState(null);

  const { data: hierData } = useQuery({
    queryKey: ['hierarchy'],
    queryFn: () => apiFetch('/api/hierarchy'),
    enabled: modalOpen,
    staleTime: 30 * 60_000,
  });

  const { data, isLoading } = useQuery({
    queryKey: ['hand-pick'],
    queryFn: () => apiFetch('/api/hand-pick'),
    staleTime: 5 * 60_000,
  });

  const allTests = data?.custom_tests || [];
  const subjCounts = {};
  allTests.forEach((t) => {
    subjCounts[t.subject_name] = (subjCounts[t.subject_name] || 0) + 1;
  });

  const subjList = activeSubject === 'All' ? allTests : allTests.filter((t) => t.subject_name === activeSubject);
  const catCounts = {};
  subjList.forEach((t) => {
    catCounts[t.category] = (catCounts[t.category] || 0) + 1;
  });

  const totalQs = subjList.reduce((s, t) => s + (Number(t.total_questions) || 0), 0);
  const ready = subjList.filter((t) => (Number(t.total_questions) || 0) > 0).length;
  const empty = subjList.length - ready;

  const toggle = (val) =>
    setSizeFilter((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));

  let filtered = subjList.filter((t) => {
    if (activeCategory !== 'All' && t.category !== activeCategory) return false;
    if (
      search.trim() &&
      !(t.name || '').toLowerCase().includes(search.trim().toLowerCase()) &&
      !(t.category || '').toLowerCase().includes(search.trim().toLowerCase())
    ) {
      return false;
    }
    if (sizeFilter.length && !sizeFilter.includes(getSizeBucket(t.total_questions))) return false;
    return true;
  });

  if (sortMode === 'qs_desc') filtered = [...filtered].sort((a, b) => (b.total_questions || 0) - (a.total_questions || 0));
  else if (sortMode === 'qs_asc') filtered = [...filtered].sort((a, b) => (a.total_questions || 0) - (b.total_questions || 0));

  async function handleCreate() {
    if (!name.trim() || !subject.trim() || !category.trim()) {
      setModalError('Please fill in all three fields.');
      return;
    }
    setCreating(true);
    setModalError('');
    try {
      const res = await apiFetch('/api/hand-pick', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), subject: subject.trim(), category: category.trim() }),
      });
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['hand-pick'] });
      navigate(`/hand-pick/${res.custom_mock_test_id}`);
    } catch (err) {
      setModalError(err.message || 'Failed to create test.');
      setCreating(false);
    }
  }

  async function confirmDeletePick() {
    if (!pendingDelete) return;
    await apiFetch(`/api/hand-pick/${pendingDelete.custom_mock_test_id}`, { method: 'DELETE' });
    setPendingDelete(null);
    queryClient.invalidateQueries({ queryKey: ['hand-pick'] });
  }

  return (
    <div className="page-hand-pick">
      <div className="pick-shell" style={{ padding: '28px 28px 64px' }}>
        <section className="top-card">
          <div className="header-row">
            <div className="header-title">
              <h1>Hand Pick</h1>
              <p>Curate your own custom question sets from bookmarks, wrong answers, or weak topics</p>
            </div>
            <div className="header-actions">
              <div className="search-box">
                <span className="search-icon">🔍</span>
                <input
                  type="text"
                  placeholder="Search custom tests..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <button
                className="add-btn"
                type="button"
                onClick={() => {
                  setName('');
                  setSubject('');
                  setCategory('');
                  setModalError('');
                  setModalOpen(true);
                }}
              >
                + Create Test
              </button>
            </div>
          </div>
        </section>

        {/* Separate Square Subject Tiles Row */}
        <div className="subject-tiles-row">
          <button
            type="button"
            className={`subj-tile ${activeSubject === 'All' ? 'active' : ''}`}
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
          {Object.entries(subjCounts).map(([subj, cnt]) => (
            <button
              key={subj}
              type="button"
              className={`subj-tile ${activeSubject === subj ? 'active' : ''}`}
              onClick={() => {
                setActiveSubject(subj);
                setActiveCategory('All');
              }}
            >
              <span className="tile-icon">{getEmoji(subj)}</span>
              <span className="tile-name">{subj}</span>
              <span className="tile-count">
                {cnt} {cnt === 1 ? 'test' : 'tests'}
              </span>
            </button>
          ))}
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
                <option value="qs_desc">Most Questions</option>
                <option value="qs_asc">Fewest Questions</option>
              </select>
            </div>

            {isLoading ? (
              <div className="empty-state">Loading custom tests...</div>
            ) : !allTests.length ? (
              <div className="empty-state">
                <div className="empty-icon">✍️</div>
                <div className="empty-title">No hand-picked tests yet</div>
                <div className="empty-sub">Click &quot;+ Create Test&quot; to build your first custom test.</div>
              </div>
            ) : !filtered.length ? (
              <div className="empty-state">No hand-picked tests match your current filters.</div>
            ) : (
              <div className="cards-stack">
                {filtered.map((t) => {
                  const qs = Number(t.total_questions) || 0;
                  return (
                    <article
                      key={t.custom_mock_test_id}
                      className={`pick-card ${qs > 0 ? 'ready' : ''}`.trim()}
                      onClick={() => {
                        navigate(`/hand-pick/${t.custom_mock_test_id}`);
                      }}
                    >
                      <div className="pick-info">
                        <div className="pick-title">{t.name}</div>
                        <div className="pick-meta">
                          <span className="subj-badge">{t.subject_name}</span>
                          <span className="cat-badge">{t.category}</span>
                          <span>
                            📄 {qs} Question{qs !== 1 ? 's' : ''}
                          </span>
                        </div>
                      </div>
                      <div className="pick-actions">
                        <Link
                          className="btn btn-primary"
                          to={`/hand-pick/${t.custom_mock_test_id}`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          Open →
                        </Link>
                        <button
                          type="button"
                          className="btn btn-del"
                          title="Delete custom test"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingDelete(t);
                          }}
                        >
                          🗑
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <aside className="right-col">
            <div className="side-card">
              <div className="side-title">Hand Pick Summary</div>
              <div className="kpi-grid">
                <div className="kpi-box">
                  <div className="kpi-val">{subjList.length}</div>
                  <div className="kpi-lbl">Custom Tests</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-val">{totalQs}</div>
                  <div className="kpi-lbl">Total Questions</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-val" style={{ color: 'var(--accent-dark)' }}>
                    {ready}
                  </div>
                  <div className="kpi-lbl">With Questions</div>
                </div>
                <div className="kpi-box">
                  <div className="kpi-val">{empty}</div>
                  <div className="kpi-lbl">Empty Drafts</div>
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
                    setSizeFilter([]);
                    setSearch('');
                    setSortMode('default');
                    setActiveCategory('All');
                  }}
                >
                  Reset
                </button>
              </div>

              <div className="filter-group">
                <div className="filter-group-lbl">Set Size</div>
                <div className="check-list">
                  {[
                    { key: 'empty', label: 'Empty (0 Qs)' },
                    { key: 'small', label: 'Compact (1–20 Qs)' },
                    { key: 'medium', label: 'Standard (21–40 Qs)' },
                    { key: 'large', label: 'Marathon (> 40 Qs)' },
                  ].map((s) => (
                    <label key={s.key} className="check-item">
                      <span>
                        <input type="checkbox" checked={sizeFilter.includes(s.key)} onChange={() => toggle(s.key)} /> {s.label}
                      </span>
                      <span className="check-count">{subjList.filter((t) => getSizeBucket(t.total_questions) === s.key).length}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>

      {modalOpen && (
        <>
          <div className="modal-overlay open" onClick={() => setModalOpen(false)} />
          <div className="modal open">
            <div className="modal-header">
              <span className="modal-title">✍️ Create Hand Pick Test</span>
              <button className="modal-close" type="button" onClick={() => setModalOpen(false)}>
                ✕
              </button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label htmlFor="hp-name">Test Name</label>
                <input id="hp-name" type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Important Idioms" />
              </div>
              <div className="field">
                <label htmlFor="hp-subject">Subject</label>
                <input
                  id="hp-subject"
                  type="text"
                  list="hp-subj-list"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. English"
                />
                <datalist id="hp-subj-list">
                  {(hierData?.subjects || []).map((s) => (
                    <option key={s.subjectId} value={s.name} />
                  ))}
                </datalist>
              </div>
              <div className="field">
                <label htmlFor="hp-category">Category</label>
                <input
                  id="hp-category"
                  type="text"
                  list="hp-cat-list"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="e.g. Idioms & Phrases"
                />
                <datalist id="hp-cat-list">
                  {(data?.categories || []).map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
              {modalError && <div className="modal-error">{modalError}</div>}
            </div>
            <div className="modal-footer">
              <button className="btn" type="button" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button className="add-btn" type="button" disabled={creating} onClick={handleCreate}>
                {creating ? 'Creating...' : '✓ Create'}
              </button>
            </div>
          </div>
        </>
      )}

      {pendingDelete && (
        <div className="confirm-overlay open">
          <div className="confirm-box">
            <div className="confirm-title">Delete Custom Test?</div>
            <div className="confirm-sub">&quot;{pendingDelete.name}&quot; will be permanently deleted.</div>
            <div className="confirm-actions">
              <button className="btn" type="button" onClick={() => setPendingDelete(null)}>
                Cancel
              </button>
              <button className="btn btn-danger" type="button" onClick={confirmDeletePick}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
