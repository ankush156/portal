import { tabStore, accountId } from '../lib/accountStorage';
import {TestSkeleton} from './PyqSetup';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { RichHtmlContent, buildQuestionHtml, getQuestionOptions } from '../components/RichQuestionRenderer';
import '../styles/custom_test_view.css';

function remapPracticeQuestion(q) {
  const parseJ = (v) => {
    if (typeof v === 'string') {
      try {
        return JSON.parse(v);
      } catch {
        return null;
      }
    }
    return v;
  };
  return {
    questionId: q.question_id,
    question: q.question,
    questionType: q.question_type || 'standard',
    contentJson: parseJ(q.content_json),
    optionsJson: parseJ(q.options_json),
    optionA: q.option_a,
    optionB: q.option_b,
    optionC: q.option_c,
    optionD: q.option_d,
    optionE: q.option_e,
    correctAnswer: q.correct_answer,
    explanation: q.explanation,
    explanationJson: parseJ(q.explanation_json),
    askedIn: q.asked_in,
    isActive: q.is_active !== false,
    isReported: Boolean(q.is_reported),
  };
}

export function CustomTestViewPage() {
  const { customMockTestId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [startingTest, setStartingTest] = useState(false);
  const [loadingPractice, setLoadingPractice] = useState(false);

  const [removeId, setRemoveId] = useState(null);
  const [removeErr, setRemoveErr] = useState('');
  const [removing, setRemoving] = useState(false);

  const [moveQId, setMoveQId] = useState(null);
  const [moveSubj, setMoveSubj] = useState('');
  const [moveCat, setMoveCat] = useState('');
  const [moveTargetId, setMoveTargetId] = useState('');
  const [moveErr, setMoveErr] = useState('');
  const [moving, setMoving] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['custom-test', customMockTestId],
    queryFn: () => apiFetch(`/api/hand-pick/${encodeURIComponent(customMockTestId)}`),
    enabled: Boolean(customMockTestId),
    staleTime: 5 * 60_000,
  });

  const { data: allTestsData } = useQuery({
    queryKey: ['hand-pick'],
    queryFn: () => apiFetch('/api/hand-pick'),
    enabled: Boolean(moveQId),
    staleTime: 5 * 60_000,
  });

  const meta = data?.meta || null;
  const questions = data?.questions || [];
  const otherTests = (allTestsData?.custom_tests || []).filter(
    (t) => t.custom_mock_test_id !== customMockTestId
  );

  const moveSubjects = Array.from(new Set(otherTests.map((t) => t.subject_name))).filter(Boolean);
  const moveCategories = Array.from(
    new Set(otherTests.filter((t) => t.subject_name === moveSubj).map((t) => t.category))
  ).filter(Boolean);
  const moveTargets = otherTests.filter((t) => t.subject_name === moveSubj && t.category === moveCat);

  async function handleStartTest() {
    setStartingTest(true);
    try {
      const res = await apiFetch(`/api/hand-pick/${encodeURIComponent(customMockTestId)}/start-test`, {
        method: 'POST',
      });
      navigate(`/tests/${encodeURIComponent(res.test_id)}?attemptNo=${res.next_attempt_no}`);
    } catch (err) {
      alert(err.message || 'Failed to start test.');
      setStartingTest(false);
    }
  }

  async function handleStartPractice() {
    setLoadingPractice(true);
    try {
      const res = await apiFetch(
        `/api/hand-pick/${encodeURIComponent(customMockTestId)}/practice-questions`
      );
      const remapped = (res.questions || []).map(remapPracticeQuestion);
      const run = crypto.randomUUID();
      tabStore.setItem('practice:handpick:' + run, JSON.stringify(remapped));
      navigate('/practice/session/handpick?run=' + run, { state: { owner: accountId(), questions: remapped } });
    } catch (err) {
      alert(err.message || 'Failed to load practice questions.');
      setLoadingPractice(false);
    }
  }

  async function confirmRemove() {
    if (!removeId) return;
    setRemoving(true);
    setRemoveErr('');
    try {
      await apiFetch(
        `/api/hand-pick/${encodeURIComponent(customMockTestId)}/questions/${encodeURIComponent(removeId)}`,
        { method: 'DELETE' }
      );
      setRemoveId(null);
      queryClient.invalidateQueries({ queryKey: ['custom-test', customMockTestId] });
      queryClient.invalidateQueries({ queryKey: ['hand-pick'] });
    } catch (err) {
      setRemoveErr(err.message || 'Could not remove question.');
    } finally {
      setRemoving(false);
    }
  }

  async function confirmMove() {
    if (!moveQId || !moveTargetId) return;
    setMoving(true);
    setMoveErr('');
    try {
      await apiFetch(`/api/hand-pick/${encodeURIComponent(customMockTestId)}/move-question`, {
        method: 'POST',
        body: JSON.stringify({
          question_id: moveQId,
          to_custom_mock_test_id: moveTargetId,
        }),
      });
      setMoveQId(null);
      queryClient.invalidateQueries({ queryKey: ['custom-test', customMockTestId] });
      queryClient.invalidateQueries({ queryKey: ['hand-pick'] });
    } catch (err) {
      setMoveErr(err.message || 'Move failed.');
    } finally {
      setMoving(false);
    }
  }

  if(startingTest||loadingPractice)return <TestSkeleton/>;
  return (
    <div className="page-custom-test">
      <div className="ctv-topbar">
        <div className="ctv-top-left">
          <Link to="/hand-pick" className="ctv-back-link">
            &larr; Hand Pick
          </Link>
          <span className="ctv-title">
            {isLoading ? 'Loading...' : isError ? 'Test not found' : meta?.name || 'Custom Test'}
          </span>
        </div>

        <div className="ctv-actions">
          <button
            type="button"
            className="ctv-btn-practice"
            disabled={!questions.length || loadingPractice}
            onClick={handleStartPractice}
          >
            {loadingPractice ? 'Loading...' : '📖 Practice'}
          </button>
          <button
            type="button"
            className="ctv-btn-test"
            disabled={!questions.length || startingTest}
            onClick={handleStartTest}
          >
            {startingTest ? 'Starting...' : '📝 Take Test'}
          </button>
        </div>
      </div>

      <div className="ctv-content">
        {meta && (
          <div className="ctv-meta-bar">
            <span className="ctv-meta-chip">&#128218; {meta.subject_name}</span>
            <span className="ctv-meta-chip">&#128193; {meta.category}</span>
            <span className="ctv-meta-chip">
              &#128203; {questions.length} Question{questions.length === 1 ? '' : 's'}
            </span>
          </div>
        )}

        {!isLoading && !questions.length ? (
          <div className="ctv-empty">
            <div style={{ fontSize: 36, marginBottom: 8 }}>&#128203;</div>
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>No questions yet</div>
            <div style={{ fontSize: 13.5, color: 'var(--ink-3)' }}>
              Go to a Mock Test or Practice session and click the + button on any question to add it here.
            </div>
          </div>
        ) : (
          questions.map((q, idx) => {
            const opts = getQuestionOptions(q);
            return (
              <div key={q.question_id} className="ctv-q-card">
                <div className="ctv-q-head">
                  <div className="ctv-q-left">
                    <span className="ctv-q-num">Q{idx + 1}</span>
                    {q.topic_name && <span className="ctv-q-tag">{q.topic_name}</span>}
                    {q.sub_topic_name && <span className="ctv-q-tag">{q.sub_topic_name}</span>}
                  </div>
                  <div className="ctv-q-actions">
                    <button
                      type="button"
                      className="ctv-btn-move"
                      onClick={() => {
                        setMoveQId(q.question_id);
                        setMoveSubj('');
                        setMoveCat('');
                        setMoveTargetId('');
                        setMoveErr('');
                      }}
                    >
                      &rarr; Move
                    </button>
                    <button
                      type="button"
                      className="ctv-btn-remove"
                      onClick={() => {
                        setRemoveId(q.question_id);
                        setRemoveErr('');
                      }}
                    >
                      &times; Remove
                    </button>
                  </div>
                </div>

                <RichHtmlContent html={buildQuestionHtml(q)} />

                <div className="ctv-opts">
                  {opts.map((opt) => (
                    <div
                      key={opt.id}
                      className={`ctv-opt${opt.id === String(q.correct_answer || '').toLowerCase() ? ' correct' : ''}`}
                    >
                      <strong>{opt.id.toUpperCase()})</strong>
                      <span>{opt.text || opt.html}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </div>

      {moveQId && (
        <div className="ctv-modal-overlay" onClick={() => setMoveQId(null)}>
          <div className="ctv-slide-panel" onClick={(e) => e.stopPropagation()}>
            <div className="ctv-panel-head">
              <span>&rarr; Move to Another Test</span>
              <button
                type="button"
                style={{ background: 'none', border: 'none', color: 'inherit', fontSize: 20, cursor: 'pointer' }}
                onClick={() => setMoveQId(null)}
              >
                &times;
              </button>
            </div>
            <div className="ctv-panel-body">
              <p style={{ fontSize: 13, color: 'var(--ink-3)' }}>
                Pick the destination Subject, Category, and Custom Test:
              </p>
              <div>
                <label>Subject</label>
                <select
                  value={moveSubj}
                  onChange={(e) => {
                    setMoveSubj(e.target.value);
                    setMoveCat('');
                    setMoveTargetId('');
                  }}
                >
                  <option value="">Choose subject</option>
                  {moveSubjects.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label>Category</label>
                <select
                  value={moveCat}
                  disabled={!moveSubj}
                  onChange={(e) => {
                    setMoveCat(e.target.value);
                    setMoveTargetId('');
                  }}
                >
                  <option value="">Choose category</option>
                  {moveCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label>Destination Test</label>
                <select
                  value={moveTargetId}
                  disabled={!moveTargets.length}
                  onChange={(e) => setMoveTargetId(e.target.value)}
                >
                  <option value="">Choose test</option>
                  {moveTargets.map((t) => (
                    <option key={t.custom_mock_test_id} value={t.custom_mock_test_id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              {moveErr && <div style={{ color: 'var(--rose)', fontSize: 13, fontWeight: 600 }}>{moveErr}</div>}
              <div style={{ marginTop: 'auto', display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" className="btn-secondary" onClick={() => setMoveQId(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  style={{
                    padding: '9px 18px',
                    borderRadius: 8,
                    border: 'none',
                    background: 'var(--amber)',
                    color: '#000',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                  disabled={!moveTargetId || moving}
                  onClick={confirmMove}
                >
                  {moving ? 'Moving...' : 'Move'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {removeId && (
        <div className="ctv-confirm-overlay" onClick={() => setRemoveId(null)}>
          <div className="ctv-confirm-box" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>Remove Question?</h3>
            <p style={{ fontSize: 13.5, color: 'var(--ink-3)', marginBottom: 16 }}>
              This will remove the question from this test.
            </p>
            {removeErr && (
              <div style={{ color: 'var(--rose)', fontSize: 13, marginBottom: 12 }}>{removeErr}</div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="btn-secondary" onClick={() => setRemoveId(null)}>
                Cancel
              </button>
              <button
                type="button"
                style={{
                  padding: '8px 16px',
                  borderRadius: 8,
                  border: 'none',
                  background: '#ef4444',
                  color: '#fff',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
                disabled={removing}
                onClick={confirmRemove}
              >
                {removing ? 'Removing...' : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
