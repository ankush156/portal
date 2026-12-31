import { tabStore, accountId } from '../lib/accountStorage';
import {useCheckpoint,restoreDraft} from '../lib/checkpoint';
import {TestSkeleton,ExamSetup} from './PyqSetup';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { useTheme } from '../context/ThemeContext';
import {
  RichHtmlContent,
  RichOptionLabel,
  buildExplanationHtml,
  buildQuestionHtml,
  getQuestionOptions,
} from '../components/RichQuestionRenderer';
import {
  AddToHandPickModal,
  ReportQuestionModal,
  SubmitSummaryModal,
} from '../components/TestModals';
import '../styles/test_runner.css';

function formatHMS(totalSeconds) {
  const sec = Math.max(0, Number(totalSeconds) || 0);
  const h = String(Math.floor(sec / 3600)).padStart(2, '0');
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export default function PracticeSessionPage() {
  const { sessionId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();

  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const storageKey = 'practice:' + sessionId + (sessionId === 'handpick' ? ':' + searchParams.get('run') : '');
  const ownState = location.state?.owner === accountId() ? location.state : null;
  const isAnalysis = searchParams.get('mode') === 'analysis';

  const [needsSetup,setNeedsSetup]=useState(!isAnalysis&&!ownState?.begun);
  const [language,setLanguage]=useState('en');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [questions, setQuestions] = useState([]);
  const [userAnswers, setUserAnswers] = useState([]);
  const [reviewStatus, setReviewStatus] = useState([]);
  const [everMarked, setEverMarked] = useState([]);
  const [isWatchOut, setIsWatchOut] = useState([]);
  const [bookmarkStatus, setBookmarkStatus] = useState([]);
  const [questionTimeSpent, setQuestionTimeSpent] = useState([]);
  const [visitedStatus, setVisitedStatus] = useState([]);

  const [currentIdx, setCurrentIdx] = useState(0);
  const [submitError, setSubmitError] = useState('');
  const [submitted, setSubmitted] = useState(isAnalysis);
  const [reviewFilter, setReviewFilter] = useState('all');
  const [mode, setMode] = useState('quiz'); // 'quiz' | 'test'

  const [totalTimerSeconds, setTotalTimerSeconds] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  const [submitStats, setSubmitStats] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [generatingMore, setGeneratingMore] = useState(false);
  const [reportQId, setReportQId] = useState(null);
  const [handPickQId, setHandPickQId] = useState(null);

  const currentIdxRef = useRef(currentIdx);
  currentIdxRef.current = currentIdx;

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!sessionId) {
        setLoadError('Invalid session URL.');
        setLoading(false);
        return;
      }

      setLoading(true);
      setLoadError('');
      setReviewFilter('all');
      setTotalTimerSeconds(0);
      setIsPaused(false);
      document.title = 'Test Portal - Practice Session';

      try {
        let loadedQuestions = [];
        let initAnswers = [];
        let initTimeSpent = [];

        if (isAnalysis) {
          const data = await queryClient.fetchQuery({
            queryKey: ['practice-session', sessionId],
            queryFn: () => apiFetch(`/api/practice/session/${encodeURIComponent(sessionId)}`),
            staleTime: 5 * 60_000,
          });
          if (cancelled) return;
          loadedQuestions = Array.isArray(data?.questions) ? data.questions : [];
          if (!loadedQuestions.length) {
            setLoadError('No questions found in this practice session.');
            setLoading(false);
            return;
          }
          initAnswers = loadedQuestions.map((q) => q.selectedAnswer ?? null);
          initTimeSpent = loadedQuestions.map((q) => Number(q.timeSpentSeconds) || 0);
          setSubmitted(true);
        } else {
          if (ownState?.handoff?.path === location.pathname + location.search || (!tabStore.getItem(storageKey) && ownState?.questions?.length)) {
            loadedQuestions = ownState.questions;
          } else {
            const stored = tabStore.getItem(storageKey);
            if (stored) {
              try {
                loadedQuestions = JSON.parse(stored) || [];
              } catch {
                loadedQuestions = [];
              }
            }
          }

          if (!Array.isArray(loadedQuestions) || loadedQuestions.length === 0) {
            setLoadError('No active practice session found. Please start a new one.');
            setLoading(false);
            return;
          }

          initAnswers = new Array(loadedQuestions.length).fill(null);
          initTimeSpent = new Array(loadedQuestions.length).fill(0);
          setSubmitted(false);
        }

        const len = loadedQuestions.length;
        const initBookmarks = new Array(len).fill(false);
        try {
          const bmRes = await queryClient.fetchQuery({
            queryKey: ['bookmarks'],
            queryFn: () => apiFetch('/api/bookmarks'),
            staleTime: 5 * 60_000,
          });
          if (!cancelled && Array.isArray(bmRes?.bookmarks)) {
            const ids = new Set(bmRes.bookmarks.map((b) => b.questionId));
            loadedQuestions.forEach((q, idx) => {
              initBookmarks[idx] = ids.has(q.questionId);
            });
          }
        } catch {
          // non-fatal
        }

        const initVisited = new Array(len).fill(false);
        if (!isAnalysis && len > 0) initVisited[0] = true;

        setQuestions(loadedQuestions);
        setUserAnswers(initAnswers);
        setReviewStatus(new Array(len).fill(false));
        setEverMarked(new Array(len).fill(false));
        setIsWatchOut(new Array(len).fill(false));
        setBookmarkStatus(initBookmarks);
        setQuestionTimeSpent(initTimeSpent);
        setVisitedStatus(initVisited);
        setCurrentIdx(0);
        if(!isAnalysis){
          const saved=restoreDraft(ownState,loadedQuestions);
          if(saved){
            setNeedsSetup(false);
            setUserAnswers(saved.userAnswers);setReviewStatus(saved.reviewStatus);setEverMarked(saved.everMarked);
            setQuestionTimeSpent(saved.questionTimeSpent);setVisitedStatus(saved.visitedStatus);setIsWatchOut(saved.isWatchOut);
            setCurrentIdx(saved.currentIdx);setMode(saved.mode);setIsPaused(saved.isPaused);setTotalTimerSeconds(saved.totalTimerSeconds);
            setLanguage(saved.language);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err?.message || 'Error loading practice session.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, isAnalysis, storageKey]);

  useEffect(() => {
    if (needsSetup || loading || loadError || submitted || isPaused || !questions.length) return undefined;
    const timer = setInterval(() => {
      setTotalTimerSeconds((prev) => prev + 1);
      setQuestionTimeSpent((prev) => {
        const idx = currentIdxRef.current;
        if (idx < 0 || idx >= prev.length) return prev;
        const copy = [...prev];
        copy[idx] = (copy[idx] || 0) + 1;
        return copy;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [needsSetup, loading, loadError, submitted, isPaused, questions.length]);

  const currentQuestion = questions[currentIdx] || null;
  const questionHtml = useMemo(() => buildQuestionHtml(currentQuestion, language), [currentQuestion,language]);
  const currentOptions = useMemo(() => getQuestionOptions(currentQuestion, language), [currentQuestion,language]);
  const explanationHtml = useMemo(() => buildExplanationHtml(currentQuestion), [currentQuestion]);

  const effectiveAnswer = userAnswers[currentIdx] ?? null;
  const showFeedback = submitted || (mode === 'quiz' && effectiveAnswer !== null);
  const hasExplanation = Boolean(
    currentQuestion &&
      (Array.isArray(currentQuestion.explanationJson)
        ? currentQuestion.explanationJson.length > 0
        : Boolean(currentQuestion.explanation))
  );

  function markVisitedAndGo(idx) {
    if (!submitted) {
      setVisitedStatus((prev) => {
        if (prev[idx]) return prev;
        const next = [...prev];
        next[idx] = true;
        return next;
      });
    }
    setCurrentIdx(idx);
  }

  function matchesFilter(idx, filter) {
    const ans = userAnswers[idx];
    const isAttempted = ans !== null && ans !== undefined;
    const isCorrect = isAttempted && ans === questions[idx]?.correctAnswer;
    if (filter === 'correct') return isCorrect;
    if (filter === 'incorrect') return isAttempted && !isCorrect;
    if (filter === 'unattempted') return !isAttempted;
    if (filter === 'watchout') return Boolean(isWatchOut[idx]);
    return true;
  }

  function navigateQuestion(step) {
    if (reviewFilter !== 'all') {
      let nextIdx = currentIdx + step;
      while (nextIdx >= 0 && nextIdx < questions.length) {
        if (matchesFilter(nextIdx, reviewFilter)) {
          markVisitedAndGo(nextIdx);
          return;
        }
        nextIdx += step;
      }
      return;
    }
    markVisitedAndGo(Math.max(0, Math.min(questions.length - 1, currentIdx + step)));
  }

  function handleSelectFilter(filter) {
    setReviewFilter(filter);
    for (let i = 0; i < questions.length; i += 1) {
      if (matchesFilter(i, filter)) {
        markVisitedAndGo(i);
        return;
      }
    }
  }

  function selectAnswer(key) {
    if (submitted || submitting) return;
    setUserAnswers((prev) => {
      const next = [...prev];
      next[currentIdx] = key;
      return next;
    });
  }

  function toggleReview() {
    if (submitted || submitting) return;
    setReviewStatus((prev) => {
      const next = [...prev];
      const val = !next[currentIdx];
      next[currentIdx] = val;
      if (val) {
        setEverMarked((em) => {
          const emCopy = [...em];
          emCopy[currentIdx] = true;
          return emCopy;
        });
      }
      return next;
    });
  }

  function toggleWatchOut() {
    setIsWatchOut((prev) => {
      const next = [...prev];
      next[currentIdx] = !next[currentIdx];
      return next;
    });
  }

  async function toggleBookmark() {
    if (!currentQuestion) return;
    try {
      const data = await apiFetch('/api/bookmarks/toggle', {
        method: 'POST',
        body: JSON.stringify({ questionId: currentQuestion.questionId, userId: 1 }),
      });
      setBookmarkStatus((prev) => {
        const next = [...prev];
        next[currentIdx] = Boolean(data.bookmarked);
        return next;
      });
      queryClient.invalidateQueries({ queryKey: ['bookmarks'] });
      queryClient.invalidateQueries({ queryKey: ['bookmarked-questions'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-insights'] });
    } catch (err) {
      console.error('Bookmark error:', err);
    }
  }

  async function fetchMoreQuestions() {
    setGeneratingMore(true);
    try {
      const data = await apiFetch('/api/practice/generate-more', {
        method: 'POST',
        body: JSON.stringify({ sessionId }),
      });
      if (!data?.questions || data.questions.length === 0) {
        window.alert('No more unique questions available in the question bank for these filters!');
        return;
      }
      const oldLen = questions.length;
      const newCount = data.questions.length;
      const combined = questions.concat(data.questions);
      setQuestions(combined);
      setUserAnswers((prev) => prev.concat(new Array(newCount).fill(null)));
      setReviewStatus((prev) => prev.concat(new Array(newCount).fill(false)));
      setEverMarked((prev) => prev.concat(new Array(newCount).fill(false)));
      setIsWatchOut((prev) => prev.concat(new Array(newCount).fill(false)));
      setBookmarkStatus((prev) => prev.concat(new Array(newCount).fill(false)));
      setQuestionTimeSpent((prev) => prev.concat(new Array(newCount).fill(0)));
      setVisitedStatus((prev) => {
        const next = prev.concat(new Array(newCount).fill(false));
        next[oldLen] = true;
        return next;
      });
      try {
        tabStore.setItem(storageKey, JSON.stringify(combined));
      } catch {
        // storage quota fallback
      }
      setCurrentIdx(oldLen);
    } catch (err) {
      console.error(err);
      window.alert('Could not load more questions.');
    } finally {
      setGeneratingMore(false);
    }
  }

  function openConfirmSubmit() {
    const total = questions.length;
    let answered = 0;
    let notAnswered = 0;
    let notVisited = 0;
    let markedReview = 0;
    let markedAnswered = 0;

    for (let i = 0; i < total; i += 1) {
      const ans = userAnswers[i];
      const rev = reviewStatus[i];
      const vis = visitedStatus[i];
      if (ans !== null && rev) markedAnswered += 1;
      else if (ans !== null && !rev) answered += 1;
      else if (ans === null && rev) markedReview += 1;
      else if (ans === null && !rev && vis) notAnswered += 1;
      else if (ans === null && !rev && !vis) notVisited += 1;
    }

    setSubmitStats({
      total,
      answered,
      notAnswered,
      notVisited,
      markedReview,
      markedAnswered,
      timeRemaining: formatHMS(totalTimerSeconds),
    });
  }

  async function confirmAndSubmitPractice() {
    setSubmitting(true);
    setSubmitError('');
    setSubmitStats(null);

    const answersPayload = questions.map((q, i) => ({
      questionId: q.questionId,
      selectedAnswer: userAnswers[i],
      isCorrect: userAnswers[i] !== null && userAnswers[i] === q.correctAnswer,
      timeSpentSeconds: questionTimeSpent[i],
    }));

    try {
      if (sessionId !== 'handpick') {
        const result = await apiFetch('/api/practice/submit', {
          method: 'POST',
          body: JSON.stringify({ sessionId, answers: answersPayload }), signal: AbortSignal.timeout(30000),
        });
        if (!result?.success) throw new Error('Submission was not confirmed.');
        queryClient.invalidateQueries({ queryKey: ['practice-session', sessionId] });
        queryClient.invalidateQueries({ queryKey: ['practice-sessions'] });
        queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
        queryClient.invalidateQueries({ queryKey: ['dashboard-insights'] });
        queryClient.invalidateQueries({ queryKey: ['dashboard-recent'] });
      }
      setSubmitted(true);
      tabStore.removeItem(storageKey);
      navigate(location.pathname + location.search, { replace: true, state: null });
      await clearCheckpoint();
      setReviewFilter('all');
      setCurrentIdx(0);
    } catch (err) {
      setSubmitError((err.message || 'Submission failed.') + ' Your answers are still here. Please retry.');
    } finally {
      setSubmitting(false);
    }
  }

  const paletteStats = useMemo(() => {
    let correctCnt = 0;
    let incorrectCnt = 0;
    let reviewCnt = 0;
    let unattemptedCnt = 0;

    const nodes = questions.map((q, i) => {
      const classes = ['palette-node'];
      if (i === currentIdx) classes.push('active');
      const ans = userAnswers[i];

      if (submitted) {
        if (ans !== null && ans !== undefined) {
          if (ans === q.correctAnswer) {
            classes.push('correct');
            correctCnt += 1;
          } else {
            classes.push('incorrect');
            incorrectCnt += 1;
          }
        } else {
          unattemptedCnt += 1;
        }
      } else if (reviewStatus[i]) {
        classes.push('reviewed');
        reviewCnt += 1;
      } else if (ans !== null && ans !== undefined) {
        classes.push('attempted');
        if (mode === 'quiz') {
          if (ans === q.correctAnswer) {
            classes.push('correct');
            correctCnt += 1;
          } else {
            classes.push('incorrect');
            incorrectCnt += 1;
          }
        }
      } else {
        if (visitedStatus[i]) classes.push('not-answered');
        unattemptedCnt += 1;
      }

      if (bookmarkStatus[i]) classes.push('bookmarked');
      if (isWatchOut[i]) classes.push('watched');

      return { idx: i, className: classes.join(' ') };
    });

    return { nodes, correctCnt, incorrectCnt, reviewCnt, unattemptedCnt };
  }, [questions, currentIdx, userAnswers, submitted, reviewStatus, mode, visitedStatus, bookmarkStatus, isWatchOut]);

  const {clearCheckpoint,status:saveStatus}=useCheckpoint(!loading&&!needsSetup&&!loadError&&!submitted&&questions.length>0&&!isAnalysis,{
    userAnswers,reviewStatus,everMarked,questionTimeSpent,visitedStatus,currentIdx,isWatchOut,mode,isPaused,totalTimerSeconds,
    ids:questions.map(q=>q.questionId),questions,language
  });

  if(loading)return <TestSkeleton/>;
  if(needsSetup&&!loadError&&currentQuestion)return <ExamSetup title="Practice" questions={questions} practice onBegin={lang=>{
    setLanguage(lang);setNeedsSetup(false);
  }}/>;

  if (loadError || !currentQuestion) {
    return (
      <div
        className="tr-shell"
        style={{ alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 }}
      >
        <div style={{ fontSize: '1.05rem', fontWeight: 600, color: '#ef4444' }}>
          {loadError || 'No questions available.'}
        </div>
        <button type="button" className="action-btn" onClick={() => navigate('/practice')}>
          Back to Practice
        </button>
      </div>
    );
  }

  const showGenerateMore =
    currentIdx === questions.length - 1 && !submitted && sessionId !== 'handpick';

  const modeTagLabel = submitted
    ? 'Review Mode'
    : mode === 'quiz'
      ? 'Practice Mode'
      : 'Test Mode';

  return (
    <div aria-busy={submitting} className={`tr-shell ${submitted ? 'analysis-mode' : ''}`}>
      {submitError && <div role="alert" style={{padding:8,textAlign:"center",color:"#b45309"}}>{submitError}</div>}
      {saveStatus && <small role="status">{saveStatus}</small>}
      <header className="test-header">
        <div className="header-left">
          <div className="header-title-main">
            {sessionId === 'handpick' ? 'Hand Pick Practice' : 'Practice Session'}
          </div>
        </div>

        <div className="header-center">
          <div className="timer-container">
            <div className="timer-label">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>{' '}
              TIME
            </div>
            <div className="timer-value">{formatHMS(totalTimerSeconds)}</div>
          </div>
        </div>

        <div className="header-right">
          <button
            type="button"
            className="theme-toggle-btn"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {theme === 'dark' ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="5" />
                <line x1="12" y1="1" x2="12" y2="3" />
                <line x1="12" y1="21" x2="12" y2="23" />
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                <line x1="1" y1="12" x2="3" y2="12" />
                <line x1="21" y1="12" x2="23" y2="12" />
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
              </svg>
            )}
          </button>

          {!submitted && (
            <div className="mode-toggle">
              <button
                type="button"
                className={`mode-btn ${mode === 'quiz' ? 'active' : ''}`}
                onClick={() => setMode('quiz')}
              >
                Quiz Mode
              </button>
              <button
                type="button"
                className={`mode-btn ${mode === 'test' ? 'active' : ''}`}
                onClick={() => setMode('test')}
              >
                Test Mode
              </button>
            </div>
          )}

          {!submitted && (
            <button type="button" className="header-pause-btn" onClick={() => setIsPaused(true)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="6" y="4" width="4" height="16" />
                <rect x="14" y="4" width="4" height="16" />
              </svg>{' '}
              Pause
            </button>
          )}
        </div>
      </header>

      <div className="app-container">
        {isPaused && (
          <div className="pause-overlay">
            <div className="pause-content">
              <h2>Test Paused</h2>
              <p>Your timer is paused and the questions are hidden.</p>
              <button type="button" className="resume-btn" onClick={() => setIsPaused(false)}>
                ▶ Resume
              </button>
            </div>
          </div>
        )}

        <main className="main-quiz-area">
          {submitted && (
            <div className="analysis-filters">
              {[
                { key: 'all', label: 'All Questions' },
                { key: 'incorrect', label: 'Incorrect Only' },
                { key: 'unattempted', label: 'Unattempted Only' },
                { key: 'correct', label: 'Correct Only' },
                { key: 'watchout', label: 'Watch Out Only' },
              ].map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  className={`filter-chip ${reviewFilter === chip.key ? 'active' : ''}`}
                  onClick={() => handleSelectFilter(chip.key)}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}

          <div className="workspace-stack">
            <div className="questions-card" key={currentIdx}>
              <div className="card-header-title">
                <span>Question</span>
                {currentQuestion.askedIn && (
                  <span className="q-asked-in-tag">Asked In: {currentQuestion.askedIn}</span>
                )}
              </div>

              <div className="question-header">
                <div className="question-header-left">
                  <span className="q-num-display">
                    Question {currentIdx + 1} of {questions.length}
                  </span>
                </div>

                <div className="question-header-actions">
                  <button
                    type="button"
                    className={`header-action-btn bookmark-btn ${bookmarkStatus[currentIdx] ? 'active' : ''}`}
                    onClick={toggleBookmark}
                  >
                    {bookmarkStatus[currentIdx] ? '★ Bookmarked' : '★ Bookmark'}
                  </button>

                  <button
                    type="button"
                    className={`header-action-btn watch-out-btn ${isWatchOut[currentIdx] ? 'active' : ''}`}
                    onClick={toggleWatchOut}
                  >
                    {isWatchOut[currentIdx] ? '⚠ Watching' : '⚠ Watch Out'}
                  </button>

                  {currentQuestion.isActive !== false && (
                    <button
                      type="button"
                      className={`header-action-btn report-btn ${currentQuestion.isReported ? 'reported' : ''}`}
                      disabled={Boolean(currentQuestion.isReported)}
                      onClick={() => {
                        if (!currentQuestion.isReported) setReportQId(currentQuestion.questionId);
                      }}
                    >
                      {currentQuestion.isReported ? '🚩 Reported' : '🚩 Report'}
                    </button>
                  )}

                  <button
                    type="button"
                    className="header-action-btn hp-btn-add"
                    onClick={() => setHandPickQId(currentQuestion.questionId)}
                  >
                    ✍+ Hand Pick
                  </button>

                  <span className="q-mode-tag">{modeTagLabel}</span>
                </div>
              </div>

              <RichHtmlContent className="question-text-box" html={questionHtml} />

              <div className="options-grid">
                {currentOptions.map((opt) => {
                  const isSelected = effectiveAnswer === opt.id;
                  const optClasses = ['option-btn'];
                  if (isSelected) optClasses.push('selected');
                  if (showFeedback) {
                    if (opt.id === currentQuestion.correctAnswer) optClasses.push('correct-show');
                    if (isSelected && opt.id !== currentQuestion.correctAnswer) {
                      optClasses.push('incorrect-show');
                    }
                  }
                  const isDisabled =
                    currentQuestion.isActive === false ||
                    (showFeedback && (mode === 'quiz' || submitted));

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={optClasses.join(' ')}
                      disabled={isDisabled}
                      onClick={() => selectAnswer(opt.id)}
                    >
                      <span className="opt-label">{opt.id}) </span>
                      <RichOptionLabel opt={opt} />
                    </button>
                  );
                })}
              </div>

              <div className="time-spent-tag">
                Time spent on this question: {questionTimeSpent[currentIdx] || 0}s
              </div>
            </div>

            {showFeedback && hasExplanation && (
              <div className="meaning-card">
                <div className="meaning-header-title">
                  <span>Explanation</span>
                </div>
                <RichHtmlContent className="exp-content" html={explanationHtml} />
              </div>
            )}
          </div>

          <div className="nav-buttons">
            <div className="nav-left-group">
              <button
                type="button"
                className="action-btn secondary"
                disabled={currentIdx === 0}
                onClick={() => navigateQuestion(-1)}
              >
                Previous
              </button>
              <button
                type="button"
                className={`action-btn review-btn ${reviewStatus[currentIdx] ? 'marked' : ''}`}
                disabled={submitted}
                onClick={toggleReview}
              >
                {reviewStatus[currentIdx] ? 'Unmark Review' : 'Mark for Review'}
              </button>
            </div>

            <div className="nav-right-group">
              {showGenerateMore ? (
                <button
                  type="button"
                  className="action-btn generate-more-btn"
                  disabled={generatingMore}
                  onClick={fetchMoreQuestions}
                >
                  {generatingMore ? 'Loading...' : 'Generate More'}
                </button>
              ) : (
                <button
                  type="button"
                  className="action-btn"
                  disabled={currentIdx === questions.length - 1}
                  onClick={() => navigateQuestion(1)}
                >
                  Next
                </button>
              )}
            </div>
          </div>
        </main>

        <aside className="test-palette-sidebar">
          <div className="score-stats">
            <div className="stat-badge">
              <span className="badge-square badge-green">{paletteStats.correctCnt}</span> Correct
            </div>
            <div className="stat-badge">
              <span className="badge-square badge-red">{paletteStats.incorrectCnt}</span> Incorrect
            </div>
            <div className="stat-badge">
              <span className="badge-square badge-purple">{paletteStats.reviewCnt}</span> Reviewed
            </div>
            <div className="stat-badge">
              <span className="badge-square badge-white">{paletteStats.unattemptedCnt}</span> Remaining
            </div>
          </div>

          <div className="palette-title">QUESTION PALETTE</div>

          <div className="palette-grid">
            {paletteStats.nodes.map((node) => (
              <div
                key={node.idx}
                className={node.className}
                onClick={() => markVisitedAndGo(node.idx)}
              >
                {node.idx + 1}
              </div>
            ))}
          </div>

          <div className="tr-sidebar-footer">
            {!submitted ? (
              <button
                type="button"
                className="action-btn submit-btn"
                style={{ width: '100%', padding: '8px 12px', fontSize: '0.88rem' }}
                disabled={submitting}
                onClick={openConfirmSubmit}
              >
                {submitting ? 'Submitting…' : 'Submit Practice'}
              </button>
            ) : (
              <button
                type="button"
                className="action-btn secondary secondary-home-btn"
                style={{ width: '100%', padding: '8px 12px', fontSize: '0.88rem' }}
                onClick={() => navigate('/practice')}
              >
                Back to Home
              </button>
            )}
          </div>
        </aside>
      </div>

      <SubmitSummaryModal
        open={Boolean(submitStats)}
        stats={submitStats}
        submitting={submitting}
        onCancel={() => setSubmitStats(null)}
        onConfirm={confirmAndSubmitPractice}
      />

      <ReportQuestionModal
        questionId={reportQId}
        onClose={() => setReportQId(null)}
        onSubmitted={(qId) => {
          setQuestions((prev) =>
            prev.map((q) => (q.questionId === qId ? { ...q, isReported: true } : q))
          );
        }}
      />

      <AddToHandPickModal questionId={handPickQId} onClose={() => setHandPickQId(null)} />
    </div>
  );
}
