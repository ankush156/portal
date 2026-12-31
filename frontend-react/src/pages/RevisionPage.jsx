import { tabStore } from '../lib/accountStorage';
import {TestSkeleton} from './PyqSetup';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import '../styles/revision.css';

function todayIso() {
  return new Date().toISOString().split('T')[0];
}

export function RevisionPage() {
  const navigate = useNavigate();
  const [subjectId, setSubjectId] = useState('');
  const [subSubjectId, setSubSubjectId] = useState('');
  const [topicId, setTopicId] = useState('');
  const [subTopicId, setSubTopicId] = useState('');

  const [currentRange, setCurrentRange] = useState('day');
  const [singleDate, setSingleDate] = useState(todayIso);
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return d.toISOString().split('T')[0];
  });
  const [endDate, setEndDate] = useState(todayIso);

  const [currentFocus, setCurrentFocus] = useState('mistakes_first');
  const [questionCount, setQuestionCount] = useState(10);
  const [generating, setGenerating] = useState(false);

  const { data: hierarchyData } = useQuery({
    queryKey: ['hierarchy'],
    queryFn: () => apiFetch('/api/hierarchy'),
    staleTime: 30 * 60_000,
  });

  function getDateRange() {
    const today = new Date();
    let sStr, eStr;
    if (currentRange === 'day') {
      if (!singleDate) return { sDate: null, eDate: null };
      sStr = singleDate;
      eStr = singleDate;
    } else if (currentRange === 'week') {
      const weekAgo = new Date();
      weekAgo.setDate(today.getDate() - 7);
      sStr = weekAgo.toISOString().split('T')[0];
      eStr = today.toISOString().split('T')[0];
    } else if (currentRange === 'month') {
      const monthAgo = new Date();
      monthAgo.setMonth(today.getMonth() - 1);
      sStr = monthAgo.toISOString().split('T')[0];
      eStr = today.toISOString().split('T')[0];
    } else {
      if (!startDate || !endDate) return { sDate: null, eDate: null };
      sStr = startDate;
      eStr = endDate;
    }
    return { sDate: `${sStr} 00:00:00`, eDate: `${eStr} 23:59:59` };
  }

  const { sDate, eDate } = getDateRange();
  const [debouncedFilterKey, setDebouncedFilterKey] = useState(
    `${sDate}|${eDate}|${currentFocus}|${subjectId}|${subSubjectId}|${topicId}|${subTopicId}`
  );

  useEffect(() => {
    const nextKey = `${sDate}|${eDate}|${currentFocus}|${subjectId}|${subSubjectId}|${topicId}|${subTopicId}`;
    const timer = setTimeout(() => setDebouncedFilterKey(nextKey), 250);
    return () => clearTimeout(timer);
  }, [sDate, eDate, currentFocus, subjectId, subSubjectId, topicId, subTopicId]);

  const [dSDate, dEDate, dFocus, dSubj, dSubSubj, dTopic, dSubTopic] = debouncedFilterKey.split('|');

  const { data: summary } = useQuery({
    queryKey: ['revision-summary', dSDate, dEDate, dFocus, dSubj, dSubSubj, dTopic, dSubTopic],
    queryFn: () => {
      const p = new URLSearchParams();
      if (dSDate && dEDate) {
        p.set('start_date', dSDate);
        p.set('end_date', dEDate);
        p.set('focus_mode', dFocus);
      }
      if (dSubj) p.set('subject_id', dSubj);
      if (dSubSubj) p.set('sub_subject_id', dSubSubj);
      if (dTopic) p.set('topic_id', dTopic);
      if (dSubTopic) p.set('sub_topic_id', dSubTopic);
      return apiFetch(`/api/revision/summary?${p.toString()}`);
    },
    enabled: Boolean(dSDate && dEDate && dSDate !== 'null' && dEDate !== 'null'),
    staleTime: 5 * 60_000,
  });

  const subjects = hierarchyData?.subjects || [];
  const subSubjects = (hierarchyData?.subSubjects || []).filter((s) => s.subjectId === Number(subjectId));
  const topics = (hierarchyData?.topics || []).filter((t) => t.subSubjectId === Number(subSubjectId));
  const subTopics = (hierarchyData?.subTopics || []).filter((st) => st.topicId === Number(topicId));
  const ready = summary?.ready_count ?? 0;
  const topTopics = summary?.top_mistake_topics || [];

  async function generateRevision(isPractice) {
    if (!sDate || !eDate) {
      alert('Please ensure dates are selected.');
      return;
    }
    setGenerating(true);
    const payload = {
      subjectId: subjectId ? Number(subjectId) : null,
      subSubjectId: subSubjectId ? Number(subSubjectId) : null,
      topicId: topicId ? Number(topicId) : null,
      subTopicId: subTopicId ? Number(subTopicId) : null,
      startDate: sDate,
      endDate: eDate,
      questionCount: Number(questionCount) || 10,
      focusMode: currentFocus,
    };
    try {
      const data = await apiFetch('/api/generate-revision-test', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!data.questions?.length) {
        alert('No attempted questions found in this time frame for the selected criteria.');
        return;
      }
      let url = `/tests/${data.testId}`;
      if (isPractice) {
        tabStore.setItem('revisionPracticePayload:' + data.testId, JSON.stringify(payload));
        url += '?practice=true';
      } else {
        url += '?attemptNo=1';
      }
      navigate(url);
    } catch (err) {
      alert(err.message);
    } finally {
      setGenerating(false);
    }
  }

  if(generating)return <TestSkeleton/>;
  return (
    <div className="page-revision">
      <div className="rev-container">
        <div className="rev-stats-row">
          <div className="rev-card rev-stat-card">
            <div>
              <div className="rev-stat-lbl">Mistakes Pending</div>
              <div className="rev-stat-num">{summary?.mistakes_pending ?? 0}</div>
            </div>
            <div className="rev-stat-icon" style={{ background: 'rgba(255,55,95,0.14)', color: '#ff375f' }}>
              &#10007;
            </div>
          </div>

          <div className="rev-card rev-stat-card">
            <div>
              <div className="rev-stat-lbl">Watch-Out Flagged</div>
              <div className="rev-stat-num">{summary?.watch_out_count ?? 0}</div>
            </div>
            <div className="rev-stat-icon" style={{ background: 'rgba(255,192,30,0.16)', color: '#ffc01e' }}>
              &#9888;
            </div>
          </div>

          <div className="rev-card rev-stat-card">
            <div>
              <div className="rev-stat-lbl">Ready in Filter</div>
              <div className="rev-stat-num">{ready}</div>
            </div>
            <div className="rev-stat-icon" style={{ background: 'var(--score-bg)', color: 'var(--score-text)' }}>
              &#8635;
            </div>
          </div>
        </div>

        <section className="rev-card">
          <div className="rev-header">
            <div>
              <h1>Revision Builder</h1>
              <p>Re-take questions from your past tests, prioritizing mistakes &amp; watch-out items.</p>
            </div>
          </div>

          <div className="rev-grid-4">
            <div className="rev-field">
              <label htmlFor="rev-subject">Subject</label>
              <select
                id="rev-subject"
                className="rev-select"
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setSubSubjectId('');
                  setTopicId('');
                  setSubTopicId('');
                }}
              >
                <option value="">All Subjects</option>
                {subjects.map((s) => (
                  <option key={s.subjectId} value={s.subjectId}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="rev-field">
              <label htmlFor="rev-sub-subject">Sub subject</label>
              <select
                id="rev-sub-subject"
                className="rev-select"
                value={subSubjectId}
                disabled={!subSubjects.length}
                onChange={(e) => {
                  setSubSubjectId(e.target.value);
                  setTopicId('');
                  setSubTopicId('');
                }}
              >
                <option value="">All Sub subjects</option>
                {subSubjects.map((s) => (
                  <option key={s.subSubjectId} value={s.subSubjectId}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="rev-field">
              <label htmlFor="rev-topic">Topic</label>
              <select
                id="rev-topic"
                className="rev-select"
                value={topicId}
                disabled={!topics.length}
                onChange={(e) => {
                  setTopicId(e.target.value);
                  setSubTopicId('');
                }}
              >
                <option value="">All Topics</option>
                {topics.map((t) => (
                  <option key={t.topicId} value={t.topicId}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="rev-field">
              <label htmlFor="rev-sub-topic">Sub topic</label>
              <select
                id="rev-sub-topic"
                className="rev-select"
                value={subTopicId}
                disabled={!subTopics.length}
                onChange={(e) => setSubTopicId(e.target.value)}
              >
                <option value="">All Sub topics</option>
                {subTopics.map((st) => (
                  <option key={st.subTopicId} value={st.subTopicId}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rev-controls-grid">
            <div>
              <label className="ctrl-label">Timeframe</label>
              <div className="pill-group">
                {[
                  { key: 'day', label: 'Revise a Day' },
                  { key: 'week', label: 'This Week' },
                  { key: 'month', label: 'This Month' },
                  { key: 'custom', label: 'Custom Range' },
                ].map((tf) => (
                  <button
                    key={tf.key}
                    className={`seg-pill tf-btn ${currentRange === tf.key ? 'active' : ''}`}
                    type="button"
                    onClick={() => setCurrentRange(tf.key)}
                  >
                    {tf.label}
                  </button>
                ))}
              </div>
              <div className="rev-date-row">
                {currentRange === 'day' && (
                  <input type="date" value={singleDate} onChange={(e) => setSingleDate(e.target.value)} />
                )}
                {currentRange === 'custom' && (
                  <>
                    <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                    <span style={{ fontSize: 12, color: 'var(--muted)' }}>to</span>
                    <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                  </>
                )}
              </div>
            </div>

            <div>
              <label className="ctrl-label">Focus Mode &amp; Question Count</label>
              <div className="pill-group">
                {[
                  { key: 'mistakes_first', label: 'Prioritize Mistakes' },
                  { key: 'only_wrong', label: 'Only Wrong' },
                  { key: 'watch_out', label: 'Watch-Out' },
                ].map((f) => (
                  <button
                    key={f.key}
                    className={`seg-pill focus-btn ${currentFocus === f.key ? 'active' : ''}`}
                    type="button"
                    onClick={() => setCurrentFocus(f.key)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="rev-count-row">
                {[10, 20, 30, 50].map((cnt) => (
                  <button
                    key={cnt}
                    className={`seg-pill count-preset ${Number(questionCount) === cnt ? 'active' : ''}`}
                    type="button"
                    onClick={() => setQuestionCount(cnt)}
                  >
                    {cnt}
                  </button>
                ))}
                <input
                  type="number"
                  id="question-count"
                  min={1}
                  max={100}
                  value={questionCount}
                  onChange={(e) => setQuestionCount(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="rev-footer">
            <div className="rev-match-pill">
              {ready} question{ready === 1 ? '' : 's'} matched in selected range
            </div>
            <div className="rev-actions">
              <button className="btn-secondary" type="button" disabled={generating} onClick={() => generateRevision(true)}>
                &#128214; Practice Mode
              </button>
              <button className="btn-primary" type="button" disabled={generating} onClick={() => generateRevision(false)}>
                {generating ? 'Generating...' : '▶ Start Revision Test'}
              </button>
            </div>
          </div>
        </section>

        <section className="rev-card">
          <div className="rev-header" style={{ marginBottom: 12 }}>
            <div>
              <h2 style={{ fontSize: 16 }}>Quick Revise by Mistake Topic</h2>
              <p style={{ fontSize: 12 }}>Jump straight into topics where you made the most mistakes</p>
            </div>
          </div>
          <div className="mistake-queue-list">
            {!topTopics.length ? (
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>No past mistakes recorded yet.</div>
            ) : (
              topTopics.map((t) => (
                <div key={t.topic_id} className="mq-item">
                  <div>
                    <div className="mq-title">
                      {t.topic_name} &bull; {t.subject_name}
                    </div>
                    <div className="mq-sub">
                      {t.mistake_count} mistake{t.mistake_count === 1 ? '' : 's'} &bull; {t.accuracy}% accuracy
                    </div>
                  </div>
                  <button
                    className="revise-mini-btn"
                    type="button"
                    onClick={() => {
                      setSubjectId(String(t.subject_id));
                      setSubSubjectId(String(t.sub_subject_id));
                      setTopicId(String(t.topic_id));
                      setSubTopicId('');
                      setCurrentRange('month');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                  >
                    Revise
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
