import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

const FOCUS_MODES = [
  { key: 'mistakes', label: 'Mistakes Pending', field: 'mistakes_pending', color: 'var(--rose)' },
  { key: 'watch_out', label: 'Watch-Out Flagged', field: 'watch_out_count', color: 'var(--amber)' },
  { key: 'all', label: 'All Ready Questions', field: 'ready_count', color: 'var(--accent)' },
];

export function RevisionPage() {
  const [selectedSubject, setSelectedSubject] = useState(null);
  const [selectedSubSubject, setSelectedSubSubject] = useState(null);
  const [focusMode, setFocusMode] = useState('mistakes');
  const [questionCount, setQuestionCount] = useState(15);
  const [generating, setGenerating] = useState(false);

  const endDate = new Date().toISOString().slice(0, 10);
  const startDate = '2024-01-01';

  const { data: hierarchy } = useQuery({
    queryKey: ['hierarchy'],
    queryFn: () => apiFetch('/api/hierarchy'),
    staleTime: 300_000,
  });

  const params = new URLSearchParams({ start_date: startDate, end_date: endDate });
  if (selectedSubject) params.set('subject_id', selectedSubject);
  if (selectedSubSubject) params.set('sub_subject_id', selectedSubSubject);

  const { data: summary, isLoading } = useQuery({
    queryKey: ['revision-summary', selectedSubject, selectedSubSubject],
    queryFn: () => apiFetch(`/api/revision/summary?${params.toString()}`),
    staleTime: 60_000,
  });

  const subjects = hierarchy?.subjects || [];
  const subSubjects = (hierarchy?.subSubjects || []).filter(
    (s) => !selectedSubject || s.subjectId === selectedSubject
  );
  const topTopics = summary?.top_mistake_topics || [];

  async function handleGenerate(isPractice) {
    setGenerating(true);
    const payload = {
      subjectId: selectedSubject,
      subSubjectId: selectedSubSubject,
      topicId: null,
      subTopicId: null,
      startDate,
      endDate,
      questionCount: Number(questionCount) || 15,
      focusMode,
    };
    try {
      const res = await apiFetch('/api/generate-revision-test', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!res.questions?.length) {
        alert('No attempted questions found for the selected criteria.');
        return;
      }
      if (isPractice) {
        sessionStorage.setItem('revisionPracticePayload', JSON.stringify(payload));
        window.location.href = `/tests/${res.testId}?practice=true`;
      } else {
        window.location.href = `/tests/${res.testId}?attemptNo=1`;
      }
    } catch (err) {
      alert(err.message);
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="page-shell">
      <section className="top-card">
        <div className="header-row">
          <div className="header-title">
            <h1>Revision Mode</h1>
            <p>Target pending mistakes and watch-out questions filtered by subject</p>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              value={questionCount}
              onChange={(e) => setQuestionCount(Number(e.target.value))}
              style={{
                padding: '8px 11px',
                borderRadius: 8,
                border: '1px solid var(--border)',
                background: 'var(--surface-soft)',
                color: 'var(--ink)',
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              <option value={10}>10 Qs</option>
              <option value={15}>15 Qs</option>
              <option value={25}>25 Qs</option>
              <option value={50}>50 Qs</option>
            </select>
            <button className="btn" type="button" disabled={generating} onClick={() => handleGenerate(true)}>
              Practice Mode
            </button>
            <button className="btn btn-primary" type="button" disabled={generating} onClick={() => handleGenerate(false)}>
              {generating ? 'Generating...' : 'Start Revision Test →'}
            </button>
          </div>
        </div>

        <div className="pill-strip">
          <button
            type="button"
            className={`pill-btn ${selectedSubject === null ? 'active' : ''}`}
            onClick={() => {
              setSelectedSubject(null);
              setSelectedSubSubject(null);
            }}
          >
            All Subjects
          </button>
          {subjects.map((s) => (
            <button
              key={s.subjectId}
              type="button"
              className={`pill-btn ${selectedSubject === s.subjectId ? 'active' : ''}`}
              onClick={() => {
                setSelectedSubject(s.subjectId);
                setSelectedSubSubject(null);
              }}
            >
              {s.name}
            </button>
          ))}
        </div>
      </section>

      <div className="body-grid">
        <div className="list-col">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
            {FOCUS_MODES.map((m) => {
              const count = summary?.[m.field] ?? 0;
              const active = focusMode === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setFocusMode(m.key)}
                  className="side-card"
                  style={{
                    textAlign: 'left',
                    cursor: 'pointer',
                    borderColor: active ? m.color : 'var(--border)',
                    borderWidth: active ? 2 : 1,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 700, color: m.color }}>{m.label}</div>
                  <div
                    style={{
                      fontFamily: "'JetBrains Mono', monospace",
                      fontSize: 22,
                      fontWeight: 700,
                      marginTop: 6,
                      color: 'var(--ink)',
                    }}
                  >
                    {isLoading ? '...' : count}
                  </div>
                </button>
              );
            })}
          </div>

          {topTopics.length > 0 && (
            <div className="side-card">
              <div className="side-title">Top Mistake Topics</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {topTopics.slice(0, 6).map((t) => (
                  <div
                    key={t.topic_id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '8px 12px',
                      borderRadius: 9,
                      background: 'var(--surface-soft)',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13.5 }}>{t.topic_name}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>{t.subject_name}</div>
                    </div>
                    <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, fontWeight: 700, color: 'var(--rose)' }}>
                      {t.mistake_count} mistakes • {t.accuracy}% acc
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <aside className="right-col">
          <div className="side-card">
            <div className="side-title">Sub-Subjects</div>
            <div className="check-list">
              <label className="check-item">
                <span>
                  <input
                    type="radio"
                    name="rev-sub"
                    checked={selectedSubSubject === null}
                    onChange={() => setSelectedSubSubject(null)}
                  />
                  All Sub-Subjects
                </span>
              </label>
              {subSubjects.map((ss) => (
                <label key={ss.subSubjectId} className="check-item">
                  <span>
                    <input
                      type="radio"
                      name="rev-sub"
                      checked={selectedSubSubject === ss.subSubjectId}
                      onChange={() => setSelectedSubSubject(ss.subSubjectId)}
                    />
                    {ss.name}
                  </span>
                </label>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
