import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';

const BUCKETS = [
  { key: 'weak', label: 'Weak (< 50%)', color: 'var(--rose)' },
  { key: 'medium', label: 'Moderate (50–75%)', color: 'var(--amber)' },
  { key: 'strong', label: 'Strong (> 75%)', color: 'var(--accent)' },
];

export function RevisionPage() {
  const [selectedSubject, setSelectedSubject] = useState(null);
  const [selectedSubSubject, setSelectedSubSubject] = useState(null);
  const [selectedTopic, setSelectedTopic] = useState(null);
  const [bucket, setBucket] = useState('weak');
  const [generating, setGenerating] = useState(false);

  const { data: hierarchy } = useQuery({
    queryKey: ['hierarchy'],
    queryFn: () => apiFetch('/api/hierarchy'),
    staleTime: 300_000,
  });

  const params = new URLSearchParams();
  if (selectedSubject) params.set('subject_id', selectedSubject);
  if (selectedSubSubject) params.set('sub_subject_id', selectedSubSubject);
  if (selectedTopic) params.set('topic_id', selectedTopic);

  const { data: summary, isLoading } = useQuery({
    queryKey: ['revision-summary', selectedSubject, selectedSubSubject, selectedTopic],
    queryFn: () => apiFetch(`/api/revision/summary?${params.toString()}`),
    staleTime: 60_000,
  });

  const subjects = hierarchy?.subjects || [];
  const subSubjects = (hierarchy?.subSubjects || []).filter(
    (s) => !selectedSubject || s.subjectId === selectedSubject
  );

  async function handleGenerate() {
    setGenerating(true);
    try {
      const res = await apiFetch('/api/generate-revision-test', {
        method: 'POST',
        body: JSON.stringify({
          bucket,
          subjectId: selectedSubject,
          subSubjectId: selectedSubSubject,
          topicId: selectedTopic,
          limit: 25,
        }),
      });
      if (res.testId) {
        window.location.href = `/tests/${res.testId}`;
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
            <p>Target weak and moderate questions filtered by subject and topic</p>
          </div>
          <button
            className="btn btn-primary"
            type="button"
            disabled={generating}
            onClick={handleGenerate}
          >
            {generating ? 'Generating...' : 'Start Revision Test →'}
          </button>
        </div>

        <div className="pill-strip">
          <button
            type="button"
            className={`pill-btn ${selectedSubject === null ? 'active' : ''}`}
            onClick={() => {
              setSelectedSubject(null);
              setSelectedSubSubject(null);
              setSelectedTopic(null);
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
                setSelectedTopic(null);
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
            {BUCKETS.map((b) => {
              const count = summary?.[b.key] ?? summary?.[`${b.key}Count`] ?? 0;
              const active = bucket === b.key;
              return (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => setBucket(b.key)}
                  className="side-card"
                  style={{
                    textAlign: 'left',
                    cursor: 'pointer',
                    borderColor: active ? b.color : 'var(--border)',
                    borderWidth: active ? 2 : 1,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 700, color: b.color }}>{b.label}</div>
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

          <div className="side-card">
            <div style={{ fontSize: 14, color: 'var(--ink-2)', lineHeight: 1.6 }}>
              Selected bucket: <strong>{BUCKETS.find((b) => b.key === bucket)?.label}</strong>. Click{' '}
              <strong>Start Revision Test →</strong> above to generate up to 25 adaptive questions.
            </div>
          </div>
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
                    onChange={() => {
                      setSelectedSubSubject(null);
                      setSelectedTopic(null);
                    }}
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
                      onChange={() => {
                        setSelectedSubSubject(ss.subSubjectId);
                        setSelectedTopic(null);
                      }}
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
