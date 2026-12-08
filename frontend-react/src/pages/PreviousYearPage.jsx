import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { apiFetch } from '../lib/api';

const EXAMS = ['CGL', 'CHSL', 'CPO'];

export function PreviousYearPage() {
  const [exam, setExam] = useState('CGL');
  const [mode, setMode] = useState('full');
  const [section, setSection] = useState('');
  const [search, setSearch] = useState('');
  const [tiers, setTiers] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [years, setYears] = useState([]);

  const { data: meta } = useQuery({
    queryKey: ['pyq-meta'],
    queryFn: () => apiFetch('/api/pyq/meta'),
    staleTime: 300_000,
  });

  const { data: sectionsData } = useQuery({
    queryKey: ['pyq-sections', exam],
    queryFn: () => apiFetch(`/api/pyq/sections?exam_name=${encodeURIComponent(exam)}`),
    enabled: mode === 'sectional',
    staleTime: 300_000,
  });

  const { data: testsData, isLoading } = useQuery({
    queryKey: ['pyq-tests', exam, mode, section],
    queryFn: () => {
      const qs = new URLSearchParams({ org: 'SSC', exam });
      if (mode === 'sectional' && section) qs.set('section', section);
      return apiFetch(`/api/pyq/tests?${qs.toString()}`);
    },
    staleTime: 60_000,
  });

  const allTests = Array.isArray(testsData) ? testsData : testsData?.tests || [];
  const availableYears = [...new Set(allTests.map((t) => String(t.year)).filter(Boolean))].sort((a, b) => b - a);
  const yearList = availableYears.length ? availableYears : (meta?.years || []).map(String);

  const toggleVal = (setter, val) =>
    setter((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));

  const filtered = allTests.filter((t) => {
    const title = (t.title || t.paper_name || t.test_id || '').toLowerCase();
    if (search && !title.includes(search.toLowerCase())) return false;
    if (tiers.length && !tiers.includes(String(t.tier || 'Tier I'))) return false;
    const isAttempted = Boolean(t.attempted || (t.attempt_count || 0) > 0);
    if (statuses.length) {
      const st = isAttempted ? 'attempted' : 'pending';
      if (!statuses.includes(st)) return false;
    }
    if (years.length && !years.includes(String(t.year))) return false;
    return true;
  });

  return (
    <div className="page-shell">
      <section className="top-card">
        <div className="header-row">
          <div className="header-title">
            <h1>Previous Year Papers</h1>
            <p>Solve real SSC CGL, CHSL &amp; CPO papers in full or sectional mode</p>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="search-box">
              <Search size={14} className="search-icon" />
              <input
                type="text"
                placeholder="Search papers..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', paddingTop: 12, borderTop: '1px solid var(--border)' }}>
          <div className="pill-strip">
            {EXAMS.map((ex) => (
              <button
                key={ex}
                type="button"
                className={`pill-btn ${exam === ex ? 'active' : ''}`}
                onClick={() => {
                  setExam(ex);
                  setSection('');
                }}
              >
                SSC {ex}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className={`pill-btn ${mode === 'full' ? 'active' : ''}`}
              onClick={() => setMode('full')}
            >
              Full Papers
            </button>
            <button
              type="button"
              className={`pill-btn ${mode === 'sectional' ? 'active' : ''}`}
              onClick={() => setMode('sectional')}
            >
              Sectional Tests
            </button>
          </div>
        </div>

        {mode === 'sectional' && (sectionsData?.sections || []).length > 0 && (
          <div className="pill-strip">
            {sectionsData.sections.map((sec) => (
              <button
                key={sec.section_name}
                type="button"
                className={`pill-btn ${section === sec.section_name ? 'active' : ''}`}
                onClick={() => setSection(sec.section_name)}
              >
                {sec.display_title || sec.section_name}
                <span className="pill-cnt">{sec.test_count}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="body-grid">
        <div className="list-col">
          {isLoading ? (
            <div className="empty-state">Loading papers...</div>
          ) : filtered.length === 0 ? (
            <div className="empty-state">No previous year papers match your filters.</div>
          ) : (
            filtered.slice(0, 60).map((t) => {
              const attempted = Boolean(t.attempted || (t.attempt_count || 0) > 0);
              return (
                <article
                  key={t.test_id}
                  className="side-card"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 16,
                    borderLeft: `4px solid ${attempted ? 'var(--accent)' : 'var(--indigo)'}`,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>
                      {t.title || t.paper_name || t.test_id}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--ink-3)', marginTop: 4 }}>
                      {t.tier || 'Tier I'} • {t.year || ''} • {t.total_questions || 100} Qs
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <a
                      className={`btn ${attempted ? '' : 'btn-primary'}`}
                      href={`/tests/${encodeURIComponent(t.test_id)}${section && mode === 'sectional' ? `?section=${encodeURIComponent(section)}` : ''}`}
                    >
                      {attempted ? 'Reattempt →' : 'Attempt →'}
                    </a>
                  </div>
                </article>
              );
            })
          )}
        </div>

        <aside className="right-col">
          <div className="side-card">
            <div className="side-title">
              <span>Filters</span>
              <button
                type="button"
                onClick={() => {
                  setTiers([]);
                  setStatuses([]);
                  setYears([]);
                  setSearch('');
                }}
                style={{ background: 'none', border: 'none', color: 'var(--accent-dark)', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}
              >
                Reset
              </button>
            </div>

            <div className="filter-group">
              <div className="filter-group-lbl">Tier</div>
              <div className="check-list">
                {['Tier I', 'Tier II'].map((tier) => (
                  <label key={tier} className="check-item">
                    <span>
                      <input
                        type="checkbox"
                        checked={tiers.includes(tier)}
                        onChange={() => toggleVal(setTiers, tier)}
                      />
                      {tier}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="filter-group">
              <div className="filter-group-lbl">Status</div>
              <div className="check-list">
                <label className="check-item">
                  <span>
                    <input
                      type="checkbox"
                      checked={statuses.includes('attempted')}
                      onChange={() => toggleVal(setStatuses, 'attempted')}
                    />
                    Attempted
                  </span>
                </label>
                <label className="check-item">
                  <span>
                    <input
                      type="checkbox"
                      checked={statuses.includes('pending')}
                      onChange={() => toggleVal(setStatuses, 'pending')}
                    />
                    Not Attempted
                  </span>
                </label>
              </div>
            </div>

            {yearList.length > 0 && (
              <div className="filter-group">
                <div className="filter-group-lbl">Year</div>
                <div className="check-list">
                  {yearList.map((y) => (
                    <label key={y} className="check-item">
                      <span>
                        <input
                          type="checkbox"
                          checked={years.includes(y)}
                          onChange={() => toggleVal(setYears, y)}
                        />
                        {y}
                      </span>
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
