import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import '../styles/test_modals.css';

export function SubmitSummaryModal({ open, stats, onCancel, onConfirm, submitting = false }) {
  if (!open || !stats) return null;
  const hasWarning =
    (stats.notAnswered || 0) > 0 || (stats.notVisited || 0) > 0 || (stats.markedReview || 0) > 0;
  const attempted = (stats.answered || 0) + (stats.markedAnswered || 0);

  return (
    <div className="sm-modal-overlay" onClick={onCancel}>
      <div className="sm-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="sm-modal-header">
          <span>EXAM SUMMARY</span>
          <button
            type="button"
            className="rm-close-btn"
            style={{ color: '#fff' }}
            onClick={onCancel}
            aria-label="Close"
          >
            &times;
          </button>
        </div>
        <div className="sm-modal-body">
          <div className="sm-stats-grid">
            <div className="sm-stat-box">
              <div className="sm-stat-val">{stats.total || 0}</div>
              <div className="sm-stat-lbl">Total Questions</div>
            </div>
            <div className="sm-stat-box">
              <div className="sm-stat-val sm-stat-answered">{stats.answered || 0}</div>
              <div className="sm-stat-lbl">Answered</div>
            </div>
            <div className="sm-stat-box">
              <div className="sm-stat-val sm-stat-not-answered">{stats.notAnswered || 0}</div>
              <div className="sm-stat-lbl">Not Answered</div>
            </div>
            <div className="sm-stat-box">
              <div className="sm-stat-val sm-stat-not-visited">{stats.notVisited || 0}</div>
              <div className="sm-stat-lbl">Not Visited</div>
            </div>
            <div className="sm-stat-box">
              <div className="sm-stat-val sm-stat-marked">{stats.markedReview || 0}</div>
              <div className="sm-stat-lbl">Marked Review</div>
            </div>
            <div className="sm-stat-box">
              <div className="sm-stat-val sm-stat-marked-ans">{stats.markedAnswered || 0}</div>
              <div className="sm-stat-lbl">Marked &amp; Ans</div>
            </div>
          </div>

          <div className="sm-summary-row">
            <span>
              Questions attempted: {attempted} / {stats.total || 0}
            </span>
            <span>Time elapsed: {stats.timeRemaining || '00:00:00'}</span>
          </div>

          {hasWarning && (
            <div className="sm-warning-box">
              You still have unattempted or marked-for-review questions. Are you sure you want to submit?
            </div>
          )}

          <div className="sm-modal-footer">
            <button type="button" className="sm-btn sm-btn-cancel" onClick={onCancel} disabled={submitting}>
              Cancel
            </button>
            <button type="button" className="sm-btn sm-btn-confirm" onClick={onConfirm} disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit Now'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ReportQuestionModal({ questionId, onClose, onSubmitted }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('Wrong Question');
  const [comments, setComments] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (questionId) {
      setReason('Wrong Question');
      setComments('');
      setError('');
    }
  }, [questionId]);

  if (!questionId) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: JSON.stringify({
          question_id: questionId,
          reason,
          comments: comments.trim() || null,
        }),
      });
      queryClient.invalidateQueries({ queryKey: ['reports'] });
      onSubmitted?.(questionId);
      onClose?.();
    } catch (err) {
      setError(err.message || 'Could not submit report.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rm-modal-overlay" onClick={onClose}>
      <div className="rm-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="rm-modal-header">
          <h3>&#128681; Report Question</h3>
          <button type="button" className="rm-close-btn" onClick={onClose}>
            &times;
          </button>
        </div>
        <form className="rm-modal-body" onSubmit={handleSubmit}>
          <div className="rm-field">
            <label htmlFor="rm-reason">Reason</label>
            <select id="rm-reason" value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="Wrong Question">Wrong Question</option>
              <option value="Wrong Answer">Wrong Answer</option>
              <option value="Formatting Issue">Formatting Issue</option>
              <option value="No Solution">No Solution</option>
            </select>
          </div>
          <div className="rm-field">
            <label htmlFor="rm-comments">Additional Comments (Optional)</label>
            <textarea
              id="rm-comments"
              rows={3}
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder="Explain what is wrong with this question..."
            />
          </div>
          {error && <div className="rm-error">{error}</div>}
          <div className="rm-footer">
            <button type="button" className="sm-btn sm-btn-cancel" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className="sm-btn"
              style={{ background: '#ef4444', color: '#fff' }}
              disabled={submitting}
            >
              {submitting ? 'Submitting...' : 'Submit Report'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AddToHandPickModal({ questionId, onClose }) {
  const queryClient = useQueryClient();
  const [testName, setTestName] = useState('');
  const [subjectName, setSubjectName] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [msg, setMsg] = useState({ text: '', type: '' });
  const [saving, setSaving] = useState(false);

  const { data: hpData } = useQuery({
    queryKey: ['hand-pick'],
    queryFn: () => apiFetch('/api/hand-pick'),
    enabled: Boolean(questionId),
    staleTime: 5 * 60_000,
  });

  const { data: hierData } = useQuery({
    queryKey: ['hierarchy'],
    queryFn: () => apiFetch('/api/hierarchy'),
    enabled: Boolean(questionId),
    staleTime: 30 * 60_000,
  });

  useEffect(() => {
    if (questionId) {
      setTestName('');
      setSubjectName('');
      setCategoryName('');
      setMsg({ text: '', type: '' });
    }
  }, [questionId]);

  if (!questionId) return null;

  const customTests = hpData?.custom_tests || [];
  const allSubjects = Array.from(
    new Set([
      ...(hierData?.subjects || []).map((s) => s.name),
      ...customTests.map((t) => t.subject_name),
    ])
  ).filter(Boolean);

  const filteredTests = customTests.filter((t) => {
    if (subjectName && t.subject_name.toLowerCase() !== subjectName.trim().toLowerCase()) return false;
    if (categoryName && t.category.toLowerCase() !== categoryName.trim().toLowerCase()) return false;
    return true;
  });

  const categories = Array.from(
    new Set(
      customTests
        .filter((t) => !subjectName || t.subject_name.toLowerCase() === subjectName.trim().toLowerCase())
        .map((t) => t.category)
    )
  ).filter(Boolean);

  function handleTestChange(val) {
    setTestName(val);
    const match = customTests.find((t) => t.name.toLowerCase() === val.trim().toLowerCase());
    if (match) {
      setSubjectName(match.subject_name || '');
      setCategoryName(match.category || '');
    }
  }

  async function handleAdd() {
    setMsg({ text: '', type: '' });
    const match = customTests.find(
      (t) =>
        t.name.toLowerCase() === testName.trim().toLowerCase() &&
        (!subjectName || t.subject_name.toLowerCase() === subjectName.trim().toLowerCase()) &&
        (!categoryName || t.category.toLowerCase() === categoryName.trim().toLowerCase())
    );
    if (!match) {
      setMsg({ text: 'Select an existing custom test from your Hand Pick list.', type: 'err' });
      return;
    }

    setSaving(true);
    try {
      const data = await apiFetch(`/api/hand-pick/${encodeURIComponent(match.custom_mock_test_id)}/add-question`, {
        method: 'POST',
        body: JSON.stringify({ question_id: questionId }),
      });
      if (data.success === false) {
        setMsg({ text: '⚠ This question is already in that test.', type: 'err' });
      } else {
        queryClient.invalidateQueries({ queryKey: ['hand-pick'] });
        queryClient.invalidateQueries({ queryKey: ['custom-test', match.custom_mock_test_id] });
        setMsg({ text: '✓ Added successfully!', type: 'ok' });
        setTimeout(() => onClose?.(), 1000);
      }
    } catch (err) {
      setMsg({ text: err.message || 'Could not add question.', type: 'err' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="hp-slide-overlay" onClick={onClose}>
      <div className="hp-slide-panel" onClick={(e) => e.stopPropagation()}>
        <div className="hp-slide-head">
          <span>+ Add to Hand Pick Test</span>
          <button type="button" className="rm-close-btn" onClick={onClose}>
            &times;
          </button>
        </div>

        <div className="hp-slide-body">
          <div>
            <label htmlFor="hp-modal-subj">Subject</label>
            <input
              id="hp-modal-subj"
              list="hp-modal-subj-list"
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              placeholder="Filter or pick subject..."
            />
            <datalist id="hp-modal-subj-list">
              {allSubjects.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </div>

          <div>
            <label htmlFor="hp-modal-cat">Category</label>
            <input
              id="hp-modal-cat"
              list="hp-modal-cat-list"
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
              placeholder="Filter or pick category..."
            />
            <datalist id="hp-modal-cat-list">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>

          <div>
            <label htmlFor="hp-modal-test">Custom Test Name</label>
            <input
              id="hp-modal-test"
              list="hp-modal-test-list"
              value={testName}
              onChange={(e) => handleTestChange(e.target.value)}
              placeholder="Choose custom test..."
            />
            <datalist id="hp-modal-test-list">
              {filteredTests.map((t) => (
                <option key={t.custom_mock_test_id} value={t.name} />
              ))}
            </datalist>
          </div>

          {msg.text && <div className={msg.type === 'ok' ? 'hp-msg-ok' : 'hp-msg-err'}>{msg.text}</div>}
        </div>

        <div className="hp-slide-foot">
          <button type="button" className="sm-btn sm-btn-cancel" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="sm-btn"
            style={{ background: '#7c3aed', color: '#fff' }}
            onClick={handleAdd}
            disabled={saving || !testName.trim()}
          >
            {saving ? 'Adding...' : 'Add Question'}
          </button>
        </div>
      </div>
    </div>
  );
}
