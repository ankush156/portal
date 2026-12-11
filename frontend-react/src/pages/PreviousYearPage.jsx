import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import '../styles/previous_year.css';

export function PreviousYearPage() {
  const [currentExam, setCurrentExam] = useState('CGL');
  const [currentMode, setCurrentMode] = useState('full');
  const [currentSection, setCurrentSection] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [checkedTiers, setCheckedTiers] = useState([]);
  const [checkedStatus, setCheckedStatus] = useState([]);
  const [checkedYears, setCheckedYears] = useState([]);

  const { data: metaData } = useQuery({
    queryKey: ['pyq-meta'],
    queryFn: () => apiFetch('/api/pyq/meta'),
    staleTime: 30 * 60_000,
  });

  const { data: sectionsData, isLoading: loadingSections } = useQuery({
    queryKey: ['pyq-sections', currentExam],
    queryFn: () => apiFetch(`/api/pyq/sections?exam_name=${encodeURIComponent(currentExam)}`),
    enabled: currentMode === 'sectional',
    staleTime: 30 * 60_000,
  });

  const sectionsList = sectionsData?.sections || [];
  const activeSection =
    currentMode === 'sectional'
      ? currentSection && sectionsList.some((s) => s.section_name === currentSection)
        ? currentSection
        : sectionsList[0]?.section_name || null
      : null;

  const { data: testsData, isLoading } = useQuery({
    queryKey: ['pyq-tests', currentExam, currentMode, activeSection],
    queryFn: () => {
      const params = new URLSearchParams({ org: 'SSC', exam: currentExam });
      if (currentMode === 'sectional' && activeSection) {
        params.set('section', activeSection);
      }
      return apiFetch(`/api/pyq/tests?${params.toString()}`);
    },
    enabled: currentMode !== 'sectional' || Boolean(activeSection),
    staleTime: 5 * 60_000,
  });

  const orgData = metaData?.metadata?.SSC || {};
  const examKeys = Object.keys(orgData);
  const yearsList = orgData[currentExam]?.years || [];
  const tests = testsData?.tests || [];

  const toggleItem = (setter, val) =>
    setter((prev) => (prev.includes(val) ? prev.filter((x) => x !== val) : [...prev, val]));

  const q = searchQuery.trim().toLowerCase();
  const filtered = tests.filter((t) => {
    if (checkedTiers.length && !checkedTiers.includes(Number(t.tier))) return false;
    if (checkedYears.length && !checkedYears.includes(Number(t.year))) return false;
    if (checkedStatus.length === 1) {
      const isAttempted = t.status === 'completed';
      if (checkedStatus[0] === 'Attempted' && !isAttempted) return false;
      if (checkedStatus[0] === 'Unattempted' && isAttempted) return false;
    }
    if (q && !(t.name || '').toLowerCase().includes(q)) return false;
    return true;
  });

  return (
    <div className="page-pyq">
      <div className="pyq-container">
        <section className="pyq-card pyq-header-card">
          <div className="pyq-header-row">
            <div>
              <h1>Previous Year Papers</h1>
              <p>Practice official previous year question papers &amp; sectional shifts</p>
            </div>
          </div>

          <div className="pyq-top-bar">
            <div className="pyq-exam-tabs">
              {examKeys.map((exam) => {
                const info = orgData[exam];
                return (
                  <button
                    key={exam}
                    type="button"
                    className={`pyq-exam-tab ${exam === currentExam ? 'active' : ''}`}
                    onClick={() => {
                      setCurrentExam(exam);
                      setCurrentSection(null);
                    }}
                  >
                    SSC {exam} <span className="pyq-count-chip">{info.total_tests}</span>
                  </button>
                );
              })}
            </div>

            <div className="pyq-top-right">
              <input
                className="pyq-search"
                type="text"
                placeholder="Search shift or date..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <div className="pill-group">
                <button
                  className={`seg-pill ${currentMode === 'full' ? 'active' : ''}`}
                  type="button"
                  onClick={() => {
                    setCurrentMode('full');
                    setCurrentSection(null);
                  }}
                >
                  Full Papers
                </button>
                <button
                  className={`seg-pill ${currentMode === 'sectional' ? 'active' : ''}`}
                  type="button"
                  onClick={() => setCurrentMode('sectional')}
                >
                  Sectional Tests
                </button>
              </div>
            </div>
          </div>

          {currentMode === 'sectional' && (
            <div className="pill-group" style={{ display: 'flex', marginTop: 12 }}>
              {loadingSections ? (
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>Loading sections...</span>
              ) : sectionsList.length === 0 ? (
                <span style={{ fontSize: 12, color: 'var(--muted)' }}>No sectional papers found.</span>
              ) : (
                sectionsList.map((sec) => (
                  <button
                    key={sec.section_name}
                    type="button"
                    className={`seg-pill ${sec.section_name === activeSection ? 'active' : ''}`}
                    onClick={() => setCurrentSection(sec.section_name)}
                  >
                    {sec.display_title} (25 Qs)
                  </button>
                ))
              )}
            </div>
          )}
        </section>

        <div className="pyq-body-grid">
          <div className="pyq-list">
            {isLoading ? (
              <div className="pyq-row" style={{ color: 'var(--muted)' }}>
                Loading papers...
              </div>
            ) : filtered.length === 0 ? (
              <div className="pyq-row" style={{ color: 'var(--muted)' }}>
                No papers match the selected filters.
              </div>
            ) : (
              filtered.map((test) => {
                const testUrl =
                  currentMode === 'sectional' && activeSection
                    ? `/tests/${test.test_id}?type=pyq&section=${encodeURIComponent(activeSection)}`
                    : `/tests/${test.test_id}?type=pyq`;
                const tierLabel = test.tier ? `Tier ${test.tier === 1 ? 'I' : test.tier === 2 ? 'II' : test.tier}` : '';
                const isDone = test.status === 'completed';
                const isProg = test.status === 'in_progress';

                return (
                  <div key={test.test_id} className="pyq-row">
                    <div>
                      <div className="pyq-row-title">{test.name}</div>
                      <div className="pyq-row-badges">
                        {tierLabel && <span className="pyq-badge">{tierLabel}</span>}
                        {test.year && <span className="pyq-badge">{test.year}</span>}
                        <span className="pyq-badge">
                          {test.total_questions} Qs &bull; {test.duration_minutes} Mins &bull; {test.total_marks} Marks
                        </span>
                        {isDone && (
                          <span className="pyq-badge done">
                            Attempted &bull; {test.user_score !== null ? test.user_score : '-'} / {test.total_marks}
                          </span>
                        )}
                        {isProg && (
                          <span className="pyq-badge" style={{ color: '#ffc01e' }}>
                            In Progress
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="pyq-row-actions">
                      {isDone ? (
                        <>
                          <Link to={`/analysis/${test.attempt_id}`} className="btn-secondary">
                            Analysis
                          </Link>
                          <Link to={testUrl} className="btn-primary">
                            Retake
                          </Link>
                        </>
                      ) : (
                        <Link to={testUrl} className="btn-primary">
                          {isProg ? 'Resume' : 'Start Test'}
                        </Link>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <aside className="pyq-filter-sidebar">
            <div>
              <div className="pyq-fg-title">Tier</div>
              <div className="pyq-fg-list">
                {[
                  { val: 1, label: 'Tier I' },
                  { val: 2, label: 'Tier II' },
                ].map((t) => (
                  <label key={t.val} className="pyq-check-label">
                    <input
                      type="checkbox"
                      checked={checkedTiers.includes(t.val)}
                      onChange={() => toggleItem(setCheckedTiers, t.val)}
                    />{' '}
                    {t.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="pyq-divider" />

            <div>
              <div className="pyq-fg-title">Status</div>
              <div className="pyq-fg-list">
                {[
                  { val: 'Attempted', label: 'Attempted' },
                  { val: 'Unattempted', label: 'Not Attempted' },
                ].map((s) => (
                  <label key={s.val} className="pyq-check-label">
                    <input
                      type="checkbox"
                      checked={checkedStatus.includes(s.val)}
                      onChange={() => toggleItem(setCheckedStatus, s.val)}
                    />{' '}
                    {s.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="pyq-divider" />

            <div>
              <div className="pyq-fg-title">Year</div>
              <div className="pyq-fg-list">
                {yearsList.map((yr) => (
                  <label key={yr} className="pyq-check-label">
                    <input
                      type="checkbox"
                      checked={checkedYears.includes(Number(yr))}
                      onChange={() => toggleItem(setCheckedYears, Number(yr))}
                    />{' '}
                    {yr}
                  </label>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
