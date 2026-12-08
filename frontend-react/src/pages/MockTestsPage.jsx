import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Plus, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api';

function getLengthBucket(q) {
  const num = Number(q) || 0;
  if (num <= 25) return 'short';
  if (num <= 50) return 'medium';
  return 'long';
}

export function MockTestsPage() {
  const queryClient = useQueryClient();
  const [activeSubject, setActiveSubject] = useState('All');
  const [activeCategory, setActiveCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [sortMode, setSortMode] = useState('default');
  const [statusFilter, setStatusFilter] = useState([]);
  const [lenFilter, setLenFilter] = useState([]);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [panelError, setPanelError] = useState('');
  const [saving, setSaving] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['mock-tests'],
    queryFn: () => apiFetch('/api/mock-tests'),
    staleTime: 60_000,
  });

  const allTests = data?.mock_tests || [];
  const subjCounts = {};
  allTests.forEach((t) => {
    subjCounts[t.subject_name] = (subjCounts[t.subject_name] || 0) + 1;
  });

  const subjList =
    activeSubject === 'All' ? allTests : allTests.filter((t) => t.subject_name === activeSubject);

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
      search &&
      !(t.mock_name || '').toLowerCase().includes(search.toLowerCase()) &&
      !(t.category || '').toLowerCase().includes(search.toLowerCase())
    ) {
      return false;
    }
    const st = (t.attempt_count || 0) > 0 ? 'attempted' : 'pending';
    if (statusFilter.length && !statusFilter.includes(st)) return false;
    if (lenFilter.length && !lenFilter.includes(getLengthBucket(t.total_questions))) return false;
    return true;
  });

  if (sortMode === 'unattempted') filtered = [...filtered].sort((a, b) => (a.attempt_count || 0) - (b.attempt_count || 0));
  if (sortMode === 'qs_desc') filtered = [...filtered].sort((a, b) => (b.total_questions || 0) - (a.total_questions || 0));
  if (sortMode === 'qs_asc') filtered = [...filtered].sort((a, b) => (a.total_questions || 0) - (b.total_questions || 0));

  async function handleStart(t, isReattempt) {
    if (isReattempt && !window.confirm('Are you sure you want to start a new reattempt for this mock test?')) return;
    try {
      const res = await apiFetch(`/api/mock-tests/${t.mock_test_id}/start`, { method: 'POST' });
      if (res.test_id) {
        window.location.href = `/tests/${res.test_id}?attemptNo=${res.next_attempt_no || 1}`;
      }
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleDelete(t) {
    const hasAttempt = (t.attempt_count || 0) > 0;
    const msg = hasAttempt
      ? `"${t.mock_name}" has attempts. It will be hidden but your history stays intact.`
      : `Delete "${t.mock_name}" permanently?`;
    if (!window.confirm(msg)) return;
    await apiFetch(`/api/mock-tests/${t.mock_test_id}`, { method: 'DELETE' });
    queryClient.invalidateQueries({ queryKey: ['mock-tests'] });
  }

  async function handleSaveMock() {
    setPanelError('');
    let parsed;
    try {
      parsed = JSON.parse(jsonText.trim());
    } catch {
      setPanelError('Invalid JSON. Please check the format and try again.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/mock-tests', {
        method: 'POST',
        body: JSON.stringify({ json_data: parsed }),
      });
      setDrawerOpen(false);
      setJsonText('');
      queryClient.invalidateQueries({ queryKey: ['mock-tests'] });
    } catch (err) {
      setPanelError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page-shell">
      <section className="top-card">
        <div className="header-row">
          <div className="header-title">
            <h1>Mock Tests</h1>
            <p>Browse subject-wise custom mocks or upload your own JSON test set</p>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="search-box">
              <Search size={14} className="search-icon" />
              <input
                type="text"
                placeholder="Search mock tests..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <button className="btn btn-primary" type="button" onClick={() => setDrawerOpen(true)}>
              <Plus size={15} />
              <span>Add Mock Test</span>
            </button>
          </div>
        </div>

        <div className="pill-strip" style={{ paddingTop: 12, borderTop: '1px solid var(--border)' }}>
          <button
            type="button"
            className={`pill-btn ${activeSubject === 'All' ? 'active' : ''}`}
            onClick={() => {
              setActiveSubject('All');
              setActiveCategory('All');
            }}
          >
            All Subjects <span className="pill-cnt">{allTests.length}</span>
          </button>
          {Object.entries(subjCounts).map(([subj, cnt]) => (
            <button
              key={subj}
              type="button"
              className={`pill-btn ${activeSubject === subj ? 'active' : ''}`}
              onClick={() => {
                setActiveSubject(subj);
                setActiveCategory('All');
              }}
            >
              {subj} <span className="pill-cnt">{cnt}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="body-grid">
        <div className="list-col">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div className="pill-strip" style={{ flex: 1 }}>
              <button
                type="button"
                className={`pill-btn ${activeCategory === 'All' ? 'active' : ''}`}
                style={{ borderRadius: 999, fontSize: 12.5, padding: '6px 12px' }}
                onClick={() => setActiveCategory('All')}
              >
                All ({subjList.length})
              </button>
              {Object.entries(catCounts).map(([cat, cnt]) => (
                <button
                  key={cat}
                  type="button"
                  className={`pill-btn ${activeCategory === cat ? 'active' : ''}`}
                  style={{ borderRadius: 999, fontSize: 12.5, padding: '6px 12px' }}
                  onClick={() => setActiveCategory(cat)}
                >
                  {cat} ({cnt})
                </button>
              ))}
            </div>
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value)}
              style={{
                padding: '7px 11px',
                borderRadius: 9,
                border: '1px solid var(--border)',
                background: 'var(--surface)',
                color: 'var(--ink)',
                fontSize: 12.5,
                fontWeight: 500,
              }}
            >
              <option value="default">Default Order</option>
              <option value="unattempted">Unattempted First</option>
              <option value="qs_desc">Most Questions</option>
              <option value="qs_asc">Fewest Questions</option>
            </select>
          </div>

          {isLoading ? (
            <div className="empty-state">Loading mock tests...</div>
          ) : filtered.length === 0 ? (
            <div className="empty-state">No mock tests match your current filters.</div>
          ) : (
            filtered.map((t) => {
              const hasAttempt = (t.attempt_count || 0) > 0;
              return (
                <article
                  key={t.mock_test_id}
                  className="side-card"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 16,
                    borderLeft: `4px solid ${hasAttempt ? 'var(--accent)' : 'var(--indigo)'}`,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{t.mock_name}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 4 }}>
                      {t.category} • {t.total_questions} Questions •{' '}
                      {hasAttempt ? `✓ ${t.attempt_count} attempt(s)` : 'Not attempted'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <button
                      type="button"
                      className={`btn ${hasAttempt ? '' : 'btn-primary'}`}
                      onClick={() => handleStart(t, hasAttempt)}
                    >
                      {hasAttempt ? 'Reattempt →' : 'Attempt →'}
                    </button>
                    {hasAttempt && t.latest_attempt_id && (
                      <a className="btn" href={`/analysis/${t.latest_attempt_id}`}>
                        Analysis
                      </a>
                    )}
                    <button type="button" className="btn" onClick={() => handleDelete(t)} title="Delete">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>

        <aside className="right-col">
          <div className="side-card">
            <div className="side-title">Mock Progress</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {[
                { label: 'Total Mocks', value: subjList.length },
                { label: 'Attempted', value: done, accent: true },
                { label: 'Pending', value: pending },
                { label: 'Completion', value: `${pct}%` },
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
                  setStatusFilter([]);
                  setLenFilter([]);
                  setSearch('');
                  setSortMode('default');
                  setActiveCategory('All');
                }}
                style={{ background: 'none', border: 'none', color: 'var(--accent-dark)', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}
              >
                Reset
              </button>
            </div>

            <div className="filter-group">
              <div className="filter-group-lbl">Attempt Status</div>
              <div className="check-list">
                <label className="check-item">
                  <span>
                    <input type="checkbox" checked={statusFilter.includes('attempted')} onChange={() => toggle(setStatusFilter, 'attempted')} />
                    Attempted
                  </span>
                  <span className="check-count">{done}</span>
                </label>
                <label className="check-item">
                  <span>
                    <input type="checkbox" checked={statusFilter.includes('pending')} onChange={() => toggle(setStatusFilter, 'pending')} />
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
                      <input type="checkbox" checked={lenFilter.includes(l.key)} onChange={() => toggle(setLenFilter, l.key)} />
                      {l.label}
                    </span>
                    <span className="check-count">{subjList.filter((t) => getLengthBucket(t.total_questions) === l.key).length}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </aside>
      </div>

      {drawerOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.5)',
            display: 'flex',
            justifyContent: 'flex-end',
            zIndex: 50,
          }}
          onClick={() => setDrawerOpen(false)}
        >
          <div
            style={{
              width: 420,
              maxWidth: '92vw',
              height: '100vh',
              background: 'var(--surface)',
              borderLeft: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 700 }}>
              <span>Add Mock Test</span>
              <button type="button" className="btn" onClick={() => setDrawerOpen(false)}>
                <X size={14} />
              </button>
            </div>
            <div style={{ padding: 20, flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-2)' }}>Paste JSON content</div>
              <textarea
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                placeholder='{"subject": "english", "mock_name": "Set 1", "category": "Grammar", "questions": [...]}'
                style={{
                  flex: 1,
                  width: '100%',
                  resize: 'none',
                  borderRadius: 10,
                  border: '1px solid var(--border)',
                  background: 'var(--surface-soft)',
                  color: 'var(--ink)',
                  padding: 12,
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 12,
                }}
              />
              {panelError && <div style={{ color: 'var(--rose)', fontSize: 12.5 }}>{panelError}</div>}
            </div>
            <div style={{ padding: '14px 20px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn" onClick={() => setDrawerOpen(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={handleSaveMock}>
                {saving ? 'Saving...' : '✓ Save Mock Test'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
