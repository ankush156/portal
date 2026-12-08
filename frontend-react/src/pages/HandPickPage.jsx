import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Plus, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api';

function getSizeBucket(q) {
  const num = Number(q) || 0;
  if (num === 0) return 'empty';
  if (num <= 20) return 'small';
  if (num <= 40) return 'medium';
  return 'large';
}

export function HandPickPage() {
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

  const { data, isLoading } = useQuery({
    queryKey: ['hand-pick'],
    queryFn: () => apiFetch('/api/hand-pick'),
    staleTime: 60_000,
  });

  const allTests = data?.custom_tests || [];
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

  const totalQs = subjList.reduce((s, t) => s + (Number(t.total_questions) || 0), 0);
  const ready = subjList.filter((t) => (Number(t.total_questions) || 0) > 0).length;
  const empty = subjList.length - ready;

  const toggle = (val) =>
    setSizeFilter((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));

  let filtered = subjList.filter((t) => {
    if (activeCategory !== 'All' && t.category !== activeCategory) return false;
    if (
      search &&
      !(t.name || '').toLowerCase().includes(search.toLowerCase()) &&
      !(t.category || '').toLowerCase().includes(search.toLowerCase())
    ) {
      return false;
    }
    if (sizeFilter.length && !sizeFilter.includes(getSizeBucket(t.total_questions))) return false;
    return true;
  });

  if (sortMode === 'qs_desc') filtered = [...filtered].sort((a, b) => (b.total_questions || 0) - (a.total_questions || 0));
  if (sortMode === 'qs_asc') filtered = [...filtered].sort((a, b) => (a.total_questions || 0) - (b.total_questions || 0));

  async function handleDelete(e, t) {
    e.stopPropagation();
    if (!window.confirm(`Delete "${t.name}" permanently?`)) return;
    await apiFetch(`/api/hand-pick/${t.custom_mock_test_id}`, { method: 'DELETE' });
    queryClient.invalidateQueries({ queryKey: ['hand-pick'] });
  }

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
      window.location.href = `/hand-pick/${res.custom_mock_test_id}`;
    } catch (err) {
      setModalError(err.message);
      setCreating(false);
    }
  }

  return (
    <div className="page-shell">
      <section className="top-card">
        <div className="header-row">
          <div className="header-title">
            <h1>Hand Pick</h1>
            <p>Curate your own custom question sets from bookmarks, wrong answers, or weak topics</p>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="search-box">
              <Search size={14} className="search-icon" />
              <input
                type="text"
                placeholder="Search custom tests..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <button className="btn btn-primary" type="button" onClick={() => setModalOpen(true)}>
              <Plus size={15} />
              <span>Create Test</span>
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
              <option value="qs_desc">Most Questions</option>
              <option value="qs_asc">Fewest Questions</option>
            </select>
          </div>

          {isLoading ? (
            <div className="empty-state">Loading custom tests...</div>
          ) : filtered.length === 0 ? (
            <div className="empty-state">No hand-picked tests match your current filters.</div>
          ) : (
            filtered.map((t) => {
              const qs = Number(t.total_questions) || 0;
              return (
                <article
                  key={t.custom_mock_test_id}
                  className="side-card"
                  onClick={() => {
                    window.location.href = `/hand-pick/${t.custom_mock_test_id}`;
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 16,
                    cursor: 'pointer',
                    borderLeft: `4px solid ${qs > 0 ? 'var(--accent)' : 'var(--amber)'}`,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{t.name}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 4 }}>
                      {t.subject_name} • {t.category} • {qs} Question{qs !== 1 ? 's' : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <a
                      className="btn btn-primary"
                      href={`/hand-pick/${t.custom_mock_test_id}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      Open →
                    </a>
                    <button type="button" className="btn" onClick={(e) => handleDelete(e, t)} title="Delete">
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
            <div className="side-title">Hand Pick Summary</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {[
                { label: 'Custom Tests', value: subjList.length },
                { label: 'Total Questions', value: totalQs },
                { label: 'With Questions', value: ready, accent: true },
                { label: 'Empty Drafts', value: empty },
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
                  setSizeFilter([]);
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
                      <input type="checkbox" checked={sizeFilter.includes(s.key)} onChange={() => toggle(s.key)} />
                      {s.label}
                    </span>
                    <span className="check-count">{subjList.filter((t) => getSizeBucket(t.total_questions) === s.key).length}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </aside>
      </div>

      {modalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 50,
          }}
          onClick={() => setModalOpen(false)}
        >
          <div
            style={{
              width: 440,
              maxWidth: '92vw',
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: 14,
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 700 }}>
              <span>Create Hand Pick Test</span>
              <button type="button" className="btn" onClick={() => setModalOpen(false)}>
                <X size={14} />
              </button>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {[
                { label: 'Test Name', val: name, set: setName, ph: 'e.g. Important Idioms' },
                { label: 'Subject', val: subject, set: setSubject, ph: 'e.g. English' },
                { label: 'Category', val: category, set: setCategory, ph: 'e.g. Idioms & Phrases' },
              ].map((f) => (
                <div key={f.label}>
                  <div className="filter-group-lbl">{f.label}</div>
                  <input
                    type="text"
                    value={f.val}
                    onChange={(e) => f.set(e.target.value)}
                    placeholder={f.ph}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 9,
                      border: '1px solid var(--border)',
                      background: 'var(--surface-soft)',
                      color: 'var(--ink)',
                      fontSize: 13,
                    }}
                  />
                </div>
              ))}
              {modalError && <div style={{ color: 'var(--rose)', fontSize: 12.5 }}>{modalError}</div>}
            </div>
            <div style={{ padding: '14px 20px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn" onClick={() => setModalOpen(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={creating} onClick={handleCreate}>
                {creating ? 'Creating...' : '✓ Create'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
