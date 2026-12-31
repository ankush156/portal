import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { RichHtmlContent, buildQuestionHtml, getQuestionOptions } from '../components/RichQuestionRenderer';
import '../styles/reports.css';

export function ReportsPage() {
  const queryClient = useQueryClient();
  const { data: account, isPending } = useQuery({
    queryKey: ['auth-me'], queryFn: () => apiFetch('/api/auth/me'),
  });
  const role = account?.user?.role;
  const canReview = role === 'moderator' || role === 'admin';
  const [tab, setTab] = useState('pending');
  const [editing, setEditing] = useState(null);
  const [jsonMode, setJsonMode] = useState(false);

  const [qText, setQText] = useState('');
  const [optA, setOptA] = useState('');
  const [optB, setOptB] = useState('');
  const [optC, setOptC] = useState('');
  const [optD, setOptD] = useState('');
  const [correctAns, setCorrectAns] = useState('a');
  const [explanation, setExplanation] = useState('');
  const [jsonText, setJsonText] = useState('');
  const [saving, setSaving] = useState(false);

  const { data: reports = [], isLoading, isError } = useQuery({
    queryKey: ['reports', tab], enabled: canReview,
    queryFn: () => apiFetch(`/api/reports?status=${encodeURIComponent(tab)}`),
    staleTime: 5 * 60_000,
  });

  if (isPending) return <p>Checking access…</p>;
  if (!canReview) return <p>Moderator access required. <Link to="/">Return home</Link></p>;

  let hasE = false;
  if (jsonMode) {
    try {
      hasE = JSON.parse(jsonText).options_json?.some(o => o.id?.toLowerCase() === 'e');
    } catch { /* The JSON may be incomplete while typing. */ }
  }

  function openEditModal(report) {
    setEditing(report);
    const isRich = Boolean(report.question_type && report.question_type !== 'standard');
    setJsonMode(isRich || report.options_json?.length === 5);
    setQText(report.question || '');
    setOptA(report.option_a || '');
    setOptB(report.option_b || '');
    setOptC(report.option_c || '');
    setOptD(report.option_d || '');
    setCorrectAns((report.correct_answer || 'a').toLowerCase());
    setExplanation(report.explanation || '');
    setJsonText(
      JSON.stringify(
        {
          question_type: report.question_type || 'standard',
          content_json: report.content_json,
          options_json: report.options_json,
          explanation_json: report.explanation_json,
        },
        null,
        2
      )
    );
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    if (!editing) return;
    let payload;
    if (jsonMode) {
      try {
        const parsed = JSON.parse(jsonText);
        payload = {
          question_type: parsed.question_type,
          content_json: parsed.content_json,
          options_json: parsed.options_json,
          explanation_json: parsed.explanation_json,
          correct_answer: correctAns,
        };
      } catch {
        alert('Invalid JSON format. Please check your syntax.');
        return;
      }
    } else {
      payload = {
        question: qText,
        option_a: optA,
        option_b: optB,
        option_c: optC,
        option_d: optD,
        correct_answer: correctAns,
        explanation: explanation.trim() || null,
      };
    }

    setSaving(true);
    try {
      await apiFetch(`/api/questions/${encodeURIComponent(editing.question_id)}/edit`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setEditing(null);
      queryClient.invalidateQueries({ queryKey: ['reports'] });
    } catch (err) {
      alert(err.message || 'Failed to update question.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(report) {
    if (!window.confirm('Are you sure you want to delete this question? It will no longer appear in future tests.')) {
      return;
    }
    try {
      await apiFetch(`/api/questions/${encodeURIComponent(report.question_id)}`, { method: 'DELETE' });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
    } catch (err) {
      alert(err.message || 'Failed to delete question.');
    }
  }

  async function handleSolve(reportId) {
    try {
      await apiFetch(`/api/reports/${encodeURIComponent(reportId)}/solve`, { method: 'PATCH' });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
    } catch (err) {
      alert(err.message || 'Failed to mark report as solved.');
    }
  }

  return (
    <div className="page-reports">
      <header className="rep-header">
        <div className="rep-header-left">
          <Link to="/" className="rep-logo-link">
            Test Portal
          </Link>
          <span style={{ color: 'var(--ink-3)' }}>/</span>
          <span style={{ color: 'var(--ink-2)' }}>Reported Questions</span>
        </div>
        <Link className="rep-btn rep-btn-ghost" to="/">
          &larr; Home
        </Link>
      </header>

      <main className="rep-main">
        <div className="rep-tabs">
          <button
            type="button"
            className={`rep-tab-btn${tab === 'pending' ? ' active' : ''}`}
            onClick={() => setTab('pending')}
          >
            Reported Questions
          </button>
          <button
            type="button"
            className={`rep-tab-btn${tab === 'solved' ? ' active' : ''}`}
            onClick={() => setTab('solved')}
          >
            Solved Questions
          </button>
        </div>

        <div className="rep-list">
          {isLoading ? (
            <div className="rep-empty">Loading reports...</div>
          ) : isError ? (
            <div className="rep-empty">Failed to load reports.</div>
          ) : !reports.length ? (
            <div className="rep-empty">No {tab} reports found.</div>
          ) : (
            reports.map((r) => {
              const opts = getQuestionOptions(r);
              return (
                <article key={r.report_id} className="rep-card">
                  <div className="rep-card-head">
                    <span className="rep-reason">&#128681; {r.reason}</span>
                    <span className="rep-date">
                      {new Date(r.created_at).toLocaleString()} | Report ID: {r.report_id.split('-')[0]}...
                    </span>
                  </div>

                  {r.comments && <div className="rep-comments">&ldquo;{r.comments}&rdquo;</div>}

                  <div className="rep-q-preview">
                    <RichHtmlContent html={buildQuestionHtml(r)} />
                    <div className="rep-options">
                      {opts.map((opt) => (
                        <div
                          key={opt.id}
                          className={`rep-opt${opt.id === String(r.correct_answer || '').toLowerCase() ? ' correct' : ''}`}
                        >
                          {opt.id.toUpperCase()}: {opt.text || opt.html}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rep-actions">
                    <button type="button" className="rep-btn rep-btn-primary" onClick={() => openEditModal(r)}>
                      Edit Question
                    </button>
                    {role === 'admin' && <button type="button" className="rep-btn rep-btn-danger" onClick={() => handleDelete(r)}>
                      Delete Question
                    </button>}
                    {tab === 'pending' && (
                      <button
                        type="button"
                        className="rep-btn rep-btn-success"
                        onClick={() => handleSolve(r.report_id)}
                      >
                        Mark as Solved
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </main>

      {editing && (
        <div className="rep-modal-overlay" onClick={() => setEditing(null)}>
          <div className="rep-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="rep-modal-head">
              <h3>Edit Question</h3>
              <button
                type="button"
                className="rep-btn rep-btn-ghost"
                style={{ padding: '4px 10px' }}
                onClick={() => setEditing(null)}
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleSaveEdit}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, cursor: 'pointer' }}>
                <input type="checkbox" disabled={editing.options_json?.length === 5} checked={jsonMode} onChange={(e) => setJsonMode(e.target.checked)} />
                <span style={{ fontSize: 13.5, fontWeight: 600 }}>Advanced JSON Edit</span>
              </label>

              {!jsonMode ? (
                <>
                  <div className="rep-field">
                    <label>Question Text</label>
                    <textarea
                      className="rep-input"
                      rows={4}
                      value={qText}
                      onChange={(e) => setQText(e.target.value)}
                    />
                  </div>
                  <div className="rep-field">
                    <label>Option A</label>
                    <input className="rep-input" value={optA} onChange={(e) => setOptA(e.target.value)} />
                  </div>
                  <div className="rep-field">
                    <label>Option B</label>
                    <input className="rep-input" value={optB} onChange={(e) => setOptB(e.target.value)} />
                  </div>
                  <div className="rep-field">
                    <label>Option C</label>
                    <input className="rep-input" value={optC} onChange={(e) => setOptC(e.target.value)} />
                  </div>
                  <div className="rep-field">
                    <label>Option D</label>
                    <input className="rep-input" value={optD} onChange={(e) => setOptD(e.target.value)} />
                  </div>
                  <div className="rep-field">
                    <label>Correct Answer</label>
                    <select className="rep-input" value={correctAns} onChange={(e) => setCorrectAns(e.target.value)}>
                      <option value="a">A</option>
                      <option value="b">B</option>
                      <option value="c">C</option>
                      <option value="d">D</option>
                      {hasE && <option value="e">E</option>}
                    </select>
                  </div>
                  <div className="rep-field">
                    <label>Explanation</label>
                    <textarea
                      className="rep-input"
                      rows={3}
                      value={explanation}
                      onChange={(e) => setExplanation(e.target.value)}
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="rep-field">
                    <label>Question JSON Payload</label>
                    <textarea
                      className="rep-input"
                      style={{ height: 320, fontFamily: 'monospace', fontSize: 12.5 }}
                      value={jsonText}
                      onChange={(e) => setJsonText(e.target.value)}
                    />
                  </div>
                  <div className="rep-field">
                    <label>Correct Answer</label>
                    <select className="rep-input" value={correctAns} onChange={(e) => setCorrectAns(e.target.value)}>
                      <option value="a">A</option>
                      <option value="b">B</option>
                      <option value="c">C</option>
                      <option value="d">D</option>
                      {hasE && <option value="e">E</option>}
                    </select>
                  </div>
                </>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className="rep-btn rep-btn-ghost" onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <button type="submit" className="rep-btn rep-btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
