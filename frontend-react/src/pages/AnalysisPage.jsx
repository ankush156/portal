import { startPaper } from '../lib/pyq';
import {PlanComparison} from '../components/PlanComparison';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import '../styles/analysis.css';


const CUTOFF_PERCENT = 0.7;

function fmtHMS(totalSec) {
  const s = Math.max(0, Math.round(totalSec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m === 0 ? `${rem}s` : `${m}m ${rem}s`;
}

function fmtDate(iso) {
  if (!iso) return 'Unknown date';
  try {
    return new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

export function AnalysisPage() {
  const { attemptId } = useParams();
  const navigate = useNavigate();

  const [tmSection, setTmSection] = useState('all');
  const [paceSection, setPaceSection] = useState('all');
  const [qmapSection, setQmapSection] = useState('all');
  const [qmapFilter, setQmapFilter] = useState('all');
  const [paceTip, setPaceTip] = useState(null);

  const {
    data: attemptData,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['attempt-detail', attemptId],
    queryFn: () => apiFetch(`/api/attempts/${encodeURIComponent(attemptId)}`),
    enabled: Boolean(attemptId),
    staleTime: query => query.state.data?.companion ? 0 : 5 * 60_000,
  });

  const testId = attemptData?.testId;

  const { data: testData } = useQuery({
    queryKey: ['test-detail', testId],
    queryFn: () => apiFetch(`/api/tests/${encodeURIComponent(testId)}`).catch(() => null),
    enabled: Boolean(testId),
    staleTime: testId?.startsWith('pyq-') ? 0 : 5 * 60_000,
  });

  const { data: historyData } = useQuery({
    queryKey: ['test-attempts-history', testId],
    queryFn: () => apiFetch(`/api/tests/${encodeURIComponent(testId)}/attempts`).catch(() => null),
    enabled: Boolean(testId),
    staleTime: testId?.startsWith('pyq-') ? 0 : 5 * 60_000,
  });

  const { data: hierData } = useQuery({
    queryKey: ['hierarchy'],
    queryFn: () => apiFetch('/api/hierarchy').catch(() => null),
    enabled: Boolean(attemptData),
    staleTime: 30 * 60_000,
  });

  const { enriched, sectionsOrder } = useMemo(() => {
    if (!attemptData) return { enriched: [], sectionsOrder: [] };
    const subjectMap = {};
    const topicMap = {};
    (hierData?.subjects || []).forEach((s) => {
      subjectMap[s.subjectId] = s.name;
    });
    (hierData?.topics || []).forEach((t) => {
      topicMap[t.topicId] = t.name;
    });

    const qMetaMap = {};
    (testData?.questions || []).forEach((q, idx) => {
      const sec = q.sectionName || subjectMap[q.subjectId] || 'General';
      const top = topicMap[q.topicId] || sec;
      qMetaMap[q.questionId] = { qNum: idx + 1, section: sec, topic: top };
    });

    const answers = attemptData.answers || [];
    const list = answers
      .map((a, idx) => {
        const meta = qMetaMap[a.questionId] || {
          qNum: idx + 1,
          section: attemptData.sectionName || 'General',
          topic: 'General',
        };
        const isAnswered =
          a.selectedAnswer !== null && a.selectedAnswer !== undefined && a.selectedAnswer !== '';
        const outcome = !isAnswered ? 'skipped' : a.isCorrect ? 'correct' : 'wrong';
        const sec = Number(a.timeSpentSeconds) || 0;
        const mapStatus =
          outcome === 'skipped'
            ? 'skipped'
            : outcome === 'wrong'
            ? 'wrong'
            : sec > 45
            ? 'slow-correct'
            : 'fast-correct';
        return {
          ...a,
          qNum: meta.qNum,
          section: meta.section,
          topic: meta.topic,
          outcome,
          sec,
          mapStatus,
          flagged: Boolean(a.wasMarkedReview || a.isWatchOut),
        };
      })
      .sort((x, y) => x.qNum - y.qNum);

    const seen = new Set();
    const order = [];
    list.forEach((q) => {
      if (!seen.has(q.section)) {
        seen.add(q.section);
        order.push(q.section);
      }
    });
    return { enriched: list, sectionsOrder: order };
  }, [attemptData, testData, hierData]);

  const attempts = historyData?.attempts || [];
  const currIdx = attempts.findIndex((a) => a.attemptId === attemptId);
  const currAttempt = currIdx >= 0 ? attempts[currIdx] : null;
  const prevAttempt = currIdx >= 0 && attempts[currIdx + 1] ? attempts[currIdx + 1] : null;
  const bestScore = attempts.length ? Math.max(...attempts.map((a) => Number(a.score))) : null;

  const sectionScorecard = useMemo(() => {
    const map = {};
    enriched.forEach((q) => {
      if (!map[q.section]) map[q.section] = { total: 0, correct: 0, wrong: 0, skipped: 0, time: 0 };
      const st = map[q.section];
      st.total += 1;
      st.time += q.sec;
      if (q.outcome === 'correct') st.correct += 1;
      else if (q.outcome === 'wrong') st.wrong += 1;
      else st.skipped += 1;
    });
    return Object.entries(map);
  }, [enriched]);

  const tmItems = useMemo(
    () => (tmSection === 'all' ? enriched : enriched.filter((q) => q.section === tmSection)),
    [enriched, tmSection]
  );

  const tmStats = useMemo(() => {
    const c = tmItems.filter((q) => q.outcome === 'correct');
    const w = tmItems.filter((q) => q.outcome === 'wrong');
    const s = tmItems.filter((q) => q.outcome === 'skipped');
    const avg = (arr) => (arr.length ? Math.round(arr.reduce((sum, x) => sum + x.sec, 0) / arr.length) : 0);
    const sum = (arr) => arr.reduce((tot, x) => tot + x.sec, 0);
    const slowest = [...tmItems].sort((a, b) => b.sec - a.sec).slice(0, 3);
    return {
      cCount: c.length,
      wCount: w.length,
      sCount: s.length,
      cAvg: avg(c),
      wAvg: avg(w),
      sAvg: avg(s),
      cSum: sum(c),
      wSum: sum(w),
      sSum: sum(s),
      slowest,
    };
  }, [tmItems]);

  const paceItems = useMemo(
    () =>
      paceSection === 'all' ? enriched.slice(0, 60) : enriched.filter((q) => q.section === paceSection),
    [enriched, paceSection]
  );

  const topicsBreakdown = useMemo(() => {
    const byTopic = {};
    enriched.forEach((q) => {
      if (q.outcome === 'skipped') return;
      const t = q.topic || q.section || 'General';
      if (!byTopic[t]) byTopic[t] = { name: t, correct: 0, total: 0 };
      byTopic[t].total += 1;
      if (q.outcome === 'correct') byTopic[t].correct += 1;
    });
    const list = Object.values(byTopic)
      .map((t) => ({ ...t, acc: Math.round((t.correct / t.total) * 100) }))
      .sort((a, b) => b.acc - a.acc);
    const topTwo = list.slice(0, 2);
    const weakTwo = list
      .filter((t) => t.acc < 70 && !topTwo.some((x) => x.name === t.name))
      .slice(-2)
      .reverse();
    return [...topTwo, ...weakTwo];
  }, [enriched]);

  if (isLoading) {
    return (
      <div className="page-analysis">
        <header className="pa-topbar">
          <div className="brand-crumbs">
            <Link to="/" className="brand-link">
              Test Portal
            </Link>
            <span>/</span>
            <span>Performance Analysis</span>
          </div>
          <Link className="btn" to={attemptData?.companion?.returnPath || "/"}>
            &larr; {attemptData?.companion?.pyq ? "Previous Year" : attemptData?.companion ? "Companion" : "Home"}
          </Link>
        </header>
        <main className="container">
          <div className="state-box">
            <div className="spinner" />
            <p>Loading your performance analysis...</p>
          </div>
        </main>
      </div>
    );
  }

  if (isError || !attemptData) {
    return (
      <div className="page-analysis">
        <header className="pa-topbar">
          <div className="brand-crumbs">
            <Link to="/" className="brand-link">
              Test Portal
            </Link>
            <span>/</span>
            <span>Performance Analysis</span>
          </div>
          <Link className="btn" to="/">
            &larr; Home
          </Link>
        </header>
        <main className="container">
          <div className="state-box">
            <h2>Could not load attempt</h2>
            <p>The attempt ID may be invalid or no longer available.</p>
            <Link className="btn btn-purple" to="/">
              &larr; Back to Home
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const {
    startedAt,
    timeTaken = 0,
    score = 0,
    correctCount = 0,
    incorrectCount = 0,
    unansweredCount = 0,
    totalQuestions = 0,
    accuracy = 0,
    completionRate = 0,
    sectionName,
  } = attemptData;

  const MARKS_CORRECT = attemptData.companion?.positive ?? 2;
  const MARKS_INCORRECT = -(attemptData.companion?.negative ?? 0.5);
  const pyq = attemptData.companion?.pyq ? attemptData.companion : null;
  const maxScore = pyq?.maximum ?? totalQuestions * MARKS_CORRECT;
  const avgTimeSecs = totalQuestions > 0 ? Math.round(timeTaken / totalQuestions) : 0;
  const cutoffScore = maxScore * CUTOFF_PERCENT;
  const passedCutoff = score >= cutoffScore;
  const pctFill = Math.max(0, Math.min(100, (score / Math.max(1, maxScore)) * 100));

  const solUrl = (q) =>
    `/tests/${encodeURIComponent(testId)}?attemptId=${encodeURIComponent(attemptId)}&mode=analysis${
      sectionName ? `&section=${encodeURIComponent(sectionName)}` : ''
    }${q ? `&q=${q.qNum}&qId=${encodeURIComponent(q.questionId)}` : ''}`;

  const reattemptUrl = `/tests/${encodeURIComponent(testId)}${
    sectionName ? `?section=${encodeURIComponent(sectionName)}` : ''
  }`;

  const circum = 2 * Math.PI * 56;
  const totalForDonut = Math.max(1, correctCount + incorrectCount + unansweredCount);
  const cLen = (correctCount / totalForDonut) * circum;
  const iLen = (incorrectCount / totalForDonut) * circum;
  const reviewItems = enriched.filter((q) => q.flagged);
  const reviewCorrect = reviewItems.filter((q) => q.isCorrect).length;

  const scoreDelta = prevAttempt ? Number(score) - Number(prevAttempt.score) : null;
  const accDelta = prevAttempt ? Number(accuracy) - Number(prevAttempt.accuracy) : null;
  const maxPaceSec = Math.max(20, ...paceItems.map((q) => q.sec));

  const qmapCounts = {
    all: enriched.length,
    'fast-correct': enriched.filter((q) => q.mapStatus === 'fast-correct').length,
    'slow-correct': enriched.filter((q) => q.mapStatus === 'slow-correct').length,
    wrong: enriched.filter((q) => q.mapStatus === 'wrong').length,
    skipped: enriched.filter((q) => q.mapStatus === 'skipped').length,
  };

  const qmapSections =
    qmapSection === 'all' ? sectionsOrder : sectionsOrder.filter((s) => s === qmapSection);

  return (
    <div className="page-analysis">
      <header className="pa-topbar">
        <div className="brand-crumbs">
          <Link to="/" className="brand-link">
            Test Portal
          </Link>
          <span>/</span>
          <span>Performance Analysis</span>
          {testData?.testName && (
            <>
              <span>/</span>
              <span>{testData.testName}</span>
            </>
          )}
        </div>
        <div className="topbar-right">
          {attempts.length > 1 && (
            <select
              className="attempt-select"
              value={attemptId}
              onChange={(e) => navigate(`/analysis/${encodeURIComponent(e.target.value)}`)}
            >
              {attempts.map((a, idx) => (
                <option key={a.attemptId} value={a.attemptId}>
                  Attempt {a.attemptNo} — Score: {a.score}
                  {idx === 0 ? ' (Latest)' : ''}
                </option>
              ))}
            </select>
          )}
          <Link className="btn" to={attemptData.companion?.returnPath || "/"}>
            &larr; {pyq ? "Previous Year" : attemptData.companion ? "Companion" : "Home"}
          </Link>
        </div>
      </header>

      <main className="container">
        <div className="content-wrap">
          <div className="page-head">
            <div>
              <h1>Performance Analysis</h1>
              <p>
                {currAttempt ? `Attempt #${attemptData.companion?.attemptNo ?? currAttempt.attemptNo} • ` : ''}
                Submitted {fmtDate(pyq?.submittedAt || startedAt)}
                {pyq ? ` • ${testData?.testName || "Previous Year"}` : sectionName ? ` • ${sectionName}` : ''}
              </p>
            </div>
            <div className="head-actions">
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  if (window.confirm('Are you sure you want to start a new reattempt for this test?')) {
                    if(pyq) return startPaper(navigate,pyq.paper,pyq.section);
                    if(!attemptData.companion) {navigate(reattemptUrl);return;}
                    try {
                      const res=await apiFetch(`/api/companion/segments/${attemptData.companion.segmentId}/start-mock?reattempt=true`,{method:'POST'});
                      navigate(res.companion?.attemptId?`/analysis/${res.companion.attemptId}`:`/tests/${res.test_id}`);
                    } catch(e){window.alert(e.message);}
                  }
                }}
              >
                &#8635; Reattempt
              </button>
              <button type="button" className="btn btn-purple" onClick={() => navigate(solUrl(null))}>
                Solutions &rarr;
              </button>
            </div>
          </div>

          <div className="kpi-row">
            <div className="card">
              <div className="kpi-lbl">Overall Score</div>
              <div className="kpi-val-row">
                <div className="kpi-val">{score}</div>
                {scoreDelta !== null && (
                  <span className={`delta-pill${scoreDelta < 0 ? ' neg' : ''}`}>
                    {scoreDelta >= 0 ? '+' : ''}
                    {scoreDelta.toFixed(1)} vs prev
                  </span>
                )}
              </div>
              <div className="kpi-sub">out of {maxScore} marks</div>
            </div>

            <div className="card">
              <div className="kpi-lbl">Accuracy</div>
              <div className="kpi-val-row">
                <div className="kpi-val">{accuracy}%</div>
                {accDelta !== null && (
                  <span className={`delta-pill${accDelta < 0 ? ' neg' : ''}`}>
                    {accDelta >= 0 ? '+' : ''}
                    {accDelta.toFixed(1)}%
                  </span>
                )}
              </div>
              <div className="kpi-sub">
                {correctCount} right / {correctCount + incorrectCount} attempted
              </div>
            </div>

            <div className="card">
              <div className="kpi-lbl">Completion Rate</div>
              <div className="kpi-val-row">
                <div className="kpi-val">{completionRate}%</div>
              </div>
              <div className="kpi-sub">
                {totalQuestions - unansweredCount} of {totalQuestions} questions
              </div>
            </div>

            <div className="card">
              <div className="kpi-lbl">Avg Time / Question</div>
              <div className="kpi-val-row">
                <div className="kpi-val">{fmtHMS(avgTimeSecs)}</div>
              </div>
              <div className="kpi-sub">Total time: {fmtHMS(timeTaken)}</div>
            </div>
          </div>

          <div className={`cutoff-banner${passedCutoff ? ' passed' : ''}`}>
            <div className="cutoff-left">
              <span style={{ fontSize: 22 }}>{passedCutoff ? '✅' : '⚠️'}</span>
              <div>
                <div className="cutoff-title">
                  {passedCutoff
                    ? `Above ${Math.round(CUTOFF_PERCENT * 100)}% Target Cutoff (${cutoffScore.toFixed(1)} marks)`
                    : `Below ${Math.round(CUTOFF_PERCENT * 100)}% Target Cutoff (${cutoffScore.toFixed(1)} marks)`}
                </div>
                <div className="cutoff-sub">
                  {passedCutoff
                    ? 'Great pacing and accuracy! Review any slow or watched questions to lock in consistency.'
                    : `Need ${(cutoffScore - score).toFixed(1)} more marks to reach target cutoff. Focus on cutting negative marks and speeding up slow topics.`}
                </div>
              </div>
            </div>
            {(prevAttempt || bestScore !== null) && (
              <div className="compare-chips">
                {prevAttempt && (
                  <span className="compare-chip">
                    Prev (#{prevAttempt.attemptNo}): {prevAttempt.score}
                  </span>
                )}
                {bestScore !== null && (
                  <span className="compare-chip">
                    Best: {bestScore}
                    {Number(score) >= bestScore ? ' (New PB!)' : ''}
                  </span>
                )}
              </div>
            )}
          </div>

          {attemptData.companion?.members && <PlanComparison members={attemptData.companion.members}/>}
          {sectionScorecard.length > 0 && (
            <div className="card">
              <div className="card-title">
                <span>Section-wise Scorecard</span>
                <span style={{ fontSize: 11.5 }}>{sectionScorecard.length} section(s)</span>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Section / Subject</th>
                      <th>Attempted</th>
                      <th>Correct</th>
                      <th>Wrong</th>
                      <th>Skipped</th>
                      <th>Score</th>
                      <th>Accuracy</th>
                      <th>Time Spent</th>
                      <th>Avg / Q</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sectionScorecard.map(([secName, st]) => {
                      const attempted = st.correct + st.wrong;
                      const acc = attempted > 0 ? Math.round((st.correct / attempted) * 100) : 0;
                      const secScore = pyq?.sections[secName]?.score ?? st.correct * MARKS_CORRECT + st.wrong * MARKS_INCORRECT;
                      const maxSec = pyq?.sections[secName]?.maximum ?? st.total * MARKS_CORRECT;
                      const avgSec = st.total > 0 ? Math.round(st.time / st.total) : 0;
                      return (
                        <tr key={secName}>
                          <td style={{ fontWeight: 700 }}>{secName}</td>
                          <td className="mono">
                            {attempted}/{st.total}
                          </td>
                          <td className="mono" style={{ color: 'var(--accent-dark)' }}>
                            {st.correct}
                          </td>
                          <td className="mono" style={{ color: 'var(--rose)' }}>
                            {st.wrong}
                          </td>
                          <td className="mono" style={{ color: 'var(--ink-3)' }}>
                            {st.skipped}
                          </td>
                          <td className="mono">
                            {secScore.toFixed(1)} / {maxSec}
                          </td>
                          <td>
                            <div className="acc-bar-wrap">
                              <div className="acc-track">
                                <div className="acc-fill" style={{ width: `${acc}%` }} />
                              </div>
                              <span className="mono">{acc}%</span>
                            </div>
                          </td>
                          <td className="mono">{fmtHMS(st.time)}</td>
                          <td className="mono">{fmtHMS(avgSec)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="grid-2">
            <div className="card donut-wrap">
              <div className="card-title" style={{ width: '100%', marginBottom: 0 }}>
                <span>Response Distribution</span>
              </div>
              <svg width="150" height="150" viewBox="0 0 150 150">
                <circle
                  cx="75"
                  cy="75"
                  r="56"
                  fill="none"
                  stroke="var(--surface-soft)"
                  strokeWidth="14"
                />
                {cLen > 0 && (
                  <circle
                    cx="75"
                    cy="75"
                    r="56"
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="14"
                    strokeDasharray={`${cLen} ${circum}`}
                    strokeDashoffset="0"
                    transform="rotate(-90 75 75)"
                  />
                )}
                {iLen > 0 && (
                  <circle
                    cx="75"
                    cy="75"
                    r="56"
                    fill="none"
                    stroke="#ef4444"
                    strokeWidth="14"
                    strokeDasharray={`${iLen} ${circum}`}
                    strokeDashoffset={-cLen}
                    transform="rotate(-90 75 75)"
                  />
                )}
                <text
                  x="75"
                  y="71"
                  textAnchor="middle"
                  fill="var(--ink)"
                  fontSize="22"
                  fontWeight="800"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {accuracy}%
                </text>
                <text x="75" y="90" textAnchor="middle" fill="var(--ink-3)" fontSize="11" fontWeight="600">
                  ACCURACY
                </text>
              </svg>

              <div className="donut-legend">
                <div className="legend-row">
                  <span>
                    <span className="dot" style={{ background: '#10b981' }} />
                    Correct
                  </span>
                  <span className="mono">{correctCount}</span>
                </div>
                <div className="legend-row">
                  <span>
                    <span className="dot" style={{ background: '#ef4444' }} />
                    Incorrect
                  </span>
                  <span className="mono">{incorrectCount}</span>
                </div>
                <div className="legend-row">
                  <span>
                    <span className="dot" style={{ background: 'var(--border-strong)' }} />
                    Skipped
                  </span>
                  <span className="mono">{unansweredCount}</span>
                </div>
                <div className="legend-row">
                  <span>
                    <span className="dot" style={{ background: 'var(--indigo)' }} />
                    Flagged / Marked
                  </span>
                  <span className="mono">
                    {reviewItems.length} ({reviewCorrect} right)
                  </span>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-title">
                <span>Score Details &amp; Target Cutoff</span>
              </div>
              <div className="score-row">
                <span>Correct Answers {!pyq?.mixed && `(+${MARKS_CORRECT} each)`}</span>
                <span className="mono">
                  {correctCount} &rarr;{' '}
                  <span className="score-row-points positive">+{(pyq?.earned ?? correctCount * MARKS_CORRECT).toFixed(1)}</span>
                </span>
              </div>
              <div className="score-row">
                <span>Wrong Answers {!pyq?.mixed && `(${MARKS_INCORRECT} each)`}</span>
                <span className="mono">
                  {incorrectCount} &rarr;{' '}
                  <span className="score-row-points negative">
                    {(pyq ? -pyq.penalty : incorrectCount * MARKS_INCORRECT).toFixed(1)}
                  </span>
                </span>
              </div>
              <div className="score-row">
                <span>Skipped (0 each)</span>
                <span className="mono">{unansweredCount} &rarr; 0.0</span>
              </div>
              <div className="score-row">
                <span>Net Score</span>
                <span className={`mono score-row-points ${score >= 0 ? 'positive' : 'negative'}`}>
                  {Number(score).toFixed(2)} / {maxScore}
                </span>
              </div>

              <div style={{ marginTop: 18 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 12,
                    color: 'var(--ink-3)',
                    marginBottom: 6,
                  }}
                >
                  <span>Cutoff target: {cutoffScore.toFixed(1)}</span>
                  <span>Max: {maxScore}</span>
                </div>
                <div
                  style={{
                    position: 'relative',
                    height: 10,
                    background: 'var(--surface-soft)',
                    borderRadius: 999,
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${pctFill}%`,
                      height: '100%',
                      background: passedCutoff ? 'var(--accent)' : 'var(--amber)',
                      borderRadius: 999,
                    }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      left: '70%',
                      top: 0,
                      bottom: 0,
                      width: 2,
                      background: 'var(--ink)',
                    }}
                    title="70% Target Cutoff"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="grid-equal">
            <div className="card">
              <div className="card-title">
                <span>Time Management &amp; Time Traps</span>
                <select
                  className="sec-select"
                  value={tmSection}
                  onChange={(e) => setTmSection(e.target.value)}
                >
                  <option value="all">All Sections</option>
                  {sectionsOrder.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="outcome-grid">
                <div className="outcome-box">
                  <div className="lbl">Correct ({tmStats.cCount})</div>
                  <div className="val" style={{ color: 'var(--accent-dark)' }}>
                    {fmtHMS(tmStats.cAvg)}
                  </div>
                  <div className="sub">avg / Q • {fmtHMS(tmStats.cSum)} total</div>
                </div>
                <div className="outcome-box">
                  <div className="lbl">Wrong ({tmStats.wCount})</div>
                  <div className="val" style={{ color: 'var(--rose)' }}>
                    {fmtHMS(tmStats.wAvg)}
                  </div>
                  <div className="sub">avg / Q • {fmtHMS(tmStats.wSum)} total</div>
                </div>
                <div className="outcome-box">
                  <div className="lbl">Skipped ({tmStats.sCount})</div>
                  <div className="val">{fmtHMS(tmStats.sAvg)}</div>
                  <div className="sub">avg / Q • {fmtHMS(tmStats.sSum)} total</div>
                </div>
              </div>

              <div className="kpi-lbl" style={{ marginBottom: 8 }}>
                Top 3 Slowest Questions
              </div>
              <div className="slow-list">
                {tmStats.slowest.map((q) => (
                  <Link key={q.questionId} to={solUrl(q)} className="slow-item" style={{ textDecoration: 'none', color: 'inherit' }}>
                    <span>
                      <strong>Q{q.qNum}</strong> • {q.topic}
                    </span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className={`badge ${q.outcome === 'correct' ? 'badge-a' : 'badge-r'}`}>
                        {q.outcome === 'correct' ? 'Slow Correct' : q.outcome === 'wrong' ? 'Wrong' : 'Skipped'}
                      </span>
                      <span className="mono">{fmtHMS(q.sec)}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </div>

            <div className="card">
              <div className="card-title">
                <span>Pacing &amp; Topic Strengths</span>
                <select
                  className="sec-select"
                  value={paceSection}
                  onChange={(e) => setPaceSection(e.target.value)}
                >
                  <option value="all">All Sections (First 60)</option>
                  {sectionsOrder.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="pacing-bars">
                {paceItems.map((q) => {
                  const hPct = Math.min(100, Math.max(8, Math.round((q.sec / maxPaceSec) * 100)));
                  const cls =
                    q.outcome === 'wrong' ? 'wrong' : q.outcome === 'skipped' ? 'skipped' : '';
                  return (
                    <Link
                      key={q.questionId}
                      to={solUrl(q)}
                      className={`pace-bar ${cls}`}
                      style={{ height: `${hPct}%` }}
                      onMouseEnter={(e) =>
                        setPaceTip({
                          text: `Q${q.qNum} • ${q.section} • ${fmtHMS(q.sec)} (${q.outcome})`,
                          x: e.clientX + 12,
                          y: e.clientY - 34,
                        })
                      }
                      onMouseMove={(e) =>
                        setPaceTip({
                          text: `Q${q.qNum} • ${q.section} • ${fmtHMS(q.sec)} (${q.outcome})`,
                          x: e.clientX + 12,
                          y: e.clientY - 34,
                        })
                      }
                      onMouseLeave={() => setPaceTip(null)}
                    />
                  );
                })}
              </div>

              <div className="kpi-lbl" style={{ marginTop: 16, marginBottom: 8 }}>
                Strong vs Weak Topics
              </div>
              <div className="topic-list">
                {!topicsBreakdown.length ? (
                  <div style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>
                    Attempt more questions to see topic strengths.
                  </div>
                ) : (
                  topicsBreakdown.map((t) => (
                    <div key={t.name} className="topic-item">
                      <span>
                        <strong>{t.name}</strong> ({t.correct}/{t.total})
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className={`badge ${t.acc < 70 ? 'badge-r' : 'badge-g'}`}>{t.acc}%</span>
                        {t.acc < 70 && (
                          <Link className="btn btn-emerald" style={{ padding: '4px 9px', fontSize: 11.5 }} to="/revision">
                            Revise
                          </Link>
                        )}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-title">
              <span>Interactive Question Map (Q1 – Q{enriched.length})</span>
              <select
                className="sec-select"
                value={qmapSection}
                onChange={(e) => setQmapSection(e.target.value)}
              >
                <option value="all">All Sections</option>
                {sectionsOrder.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="qmap-filters">
              {[
                ['all', `All (${qmapCounts.all})`],
                ['fast-correct', `Fast Correct (${qmapCounts['fast-correct']})`],
                ['slow-correct', `Slow Correct (${qmapCounts['slow-correct']})`],
                ['reviewed', `Marked for Review Only (${enriched.filter(q=>q.wasMarkedReview).length})`],
                ['wrong', `Wrong (${qmapCounts.wrong})`],
                ['skipped', `Skipped (${qmapCounts.skipped})`],
              ].map(([key, lbl]) => (
                <button
                  key={key}
                  type="button"
                  className={`qmap-pill${qmapFilter === key ? ' active' : ''}`}
                  onClick={() => setQmapFilter(key)}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="qmap-sections-row">
              {qmapSections.map((sec) => {
                const cells = enriched.filter(
                  (q) => q.section === sec && (qmapFilter === 'all' || (qmapFilter==='reviewed' && q.wasMarkedReview) || q.mapStatus === qmapFilter)
                );
                if (!cells.length) return null;
                const displaySec = sec.length > 22 ? `${sec.slice(0, 20)}…` : sec;
                return (
                  <div
                    key={sec}
                    className={`qmap-sec-block${qmapSections.length === 1 ? ' single' : ''}`}
                  >
                    <div className="qmap-sec-title">
                      <span title={sec}>{displaySec}</span>
                      <span>{cells.length}</span>
                    </div>
                    <div className="qmap-grid">
                      {cells.map((q) => (
                        <Link
                          key={q.questionId}
                          to={solUrl(q)}
                          className={`qcell ${q.mapStatus}${q.wasMarkedReview?" was-reviewed":""}`}
                          title={`Q${q.qNum}${q.wasMarkedReview?" · Marked for review":""} • ${fmtHMS(q.sec)} • Click to view Solution`}
                        >
                          {q.qNum}
                          {q.flagged && <span className="review-dot" />}
                        </Link>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="qmap-legend">
              <span>
                <span className="dot" style={{ background: 'var(--accent)' }} /> Fast &amp; Correct (&le; 45s)
              </span>
              <span>
                <span className="dot" style={{ background: 'var(--amber)' }} /> Slow &amp; Correct (&gt; 45s)
              </span>
              <span>
                <span className="dot" style={{ background: 'var(--rose)' }} /> Incorrect
              </span>
              <span>
                <span className="dot" style={{ background: 'var(--border-strong)' }} /> Skipped
              </span>
              <span>
                <span className="dot" style={{ background: 'var(--indigo)' }} /> Purple Dot = Marked / Watch-Out
              </span>
            </div>
          </div>
        </div>
      </main>

      {paceTip && (
        <div className="pace-tooltip" style={{ left: paceTip.x, top: paceTip.y }}>
          {paceTip.text}
        </div>
      )}
    </div>
  );
}
