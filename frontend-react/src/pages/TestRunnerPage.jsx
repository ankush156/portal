import { tabStore, accountId } from '../lib/accountStorage';
import {useCheckpoint,restoreDraft} from '../lib/checkpoint';
import {TestSkeleton,ExamSetup} from './PyqSetup';
import {MemberMenu,Votes} from '../components/PlanComparison';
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

function checkCorrectness(q, ans) {
  if (ans === null || ans === undefined) return false;
  if (Array.isArray(ans)) return JSON.stringify(ans) === q.correctAnswer;
  return ans === q.correctAnswer;
}

export default function TestRunnerPage() {
  const { testId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();

  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const modeParam = searchParams.get('mode');
  const attemptParam = searchParams.get('attemptId');
  const sectionParam = searchParams.get('section');
  const isPracticeRevision = searchParams.get('practice') === 'true';
  const targetQId = searchParams.get('qId');
  const targetQNum = searchParams.get('q');

  const isAnalysisRoute = modeParam === 'analysis' && Boolean(attemptParam);

  const [needsSetup,setNeedsSetup]=useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [testTitle, setTestTitle] = useState('Test');
  const collectionMock=useRef(false),startingMock=useRef(false);
  const [canRetry,setCanRetry]=useState(true);
  const [isMockTest, setIsMockTest] = useState(true);

  const [questions, setQuestions] = useState([]);
  const [userAnswers, setUserAnswers] = useState([]);
  const [reattemptAnswers, setReattemptAnswers] = useState([]);
  const [reviewStatus, setReviewStatus] = useState([]);
  const [everMarked, setEverMarked] = useState([]);
  const [isWatchOut, setIsWatchOut] = useState([]);
  const [bookmarkStatus, setBookmarkStatus] = useState([]);
  const [visitedStatus, setVisitedStatus] = useState([]);
  const [questionTimeSpent, setQuestionTimeSpent] = useState([]);

  const [currentIdx, setCurrentIdx] = useState(0);
  const [currentLang, setCurrentLang] = useState('en');
  const [activeSectionName, setActiveSectionName] = useState(null);
  const [mode, setMode] = useState('test'); // 'quiz' | 'test'
  const [activeMode, setActiveMode] = useState(isAnalysisRoute ? 'analysis' : 'normal');
  const [submitted, setSubmitted] = useState(isAnalysisRoute);
  const [fallbackReview, setFallbackReview] = useState(false);
  const [reviewFilter, setReviewFilter] = useState('all');
  const [isReattemptActive, setIsReattemptActive] = useState(false);
  const [attemptId, setAttemptId] = useState(attemptParam || null);
  const [startedAt, setStartedAt] = useState(() => new Date().toISOString());

  const [totalTimerSeconds, setTotalTimerSeconds] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [pyqHistory,setPyqHistory] = useState([]);
  const [companion, setCompanion] = useState(null);
  const [confirmPart,setConfirmPart]=useState(false);
  const [advancing,setAdvancing]=useState(false);
  const advancingRef=useRef(false);
  const [remaining, setRemaining] = useState(0);
  const [draftError, setDraftError] = useState('');
  const draftQueue = useRef(Promise.resolve());
  const autoSubmitRef = useRef(false);
  const deadlineRef = useRef(0);
  const latestDraft = useRef(null);
  const [leaving,setLeaving]=useState(false);
  const draftKey=runId=>'portal.pending.'+runId;
  function forgetDraft(runId) {
    try {tabStore.removeItem(draftKey(runId))} catch {}
  }

  // Modals & Popovers
  const [submitStats, setSubmitStats] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [generatingMore, setGeneratingMore] = useState(false);
  const [reportQId, setReportQId] = useState(null);
  const [handPickQId, setHandPickQId] = useState(null);

  // Rating Popover
  const [ratingOpen, setRatingOpen] = useState(false);
  const [ratingVal, setRatingVal] = useState(15);
  const [savingRating, setSavingRating] = useState(false);
  const ratingPanelRef = useRef(null);
  const rateBtnRef = useRef(null);

  // Notes Editor
  const [noteEditMode, setNoteEditMode] = useState(false);
  const [noteForceShowCard, setNoteForceShowCard] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const currentIdxRef = useRef(currentIdx);
  currentIdxRef.current = currentIdx;

  // Load test (and attempt if analysis mode)
  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!testId) {
        setLoadError('Invalid test URL.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setLoadError('');
      setFallbackReview(false);
      setIsReattemptActive(false);
      setReviewFilter('all');
      setTotalTimerSeconds(0);
      setIsPaused(false);
      setCurrentLang('en');
      setCompanion(null); autoSubmitRef.current = false; setDraftError('');

      try {
        if (testId.startsWith('pyq-') && !isAnalysisRoute) {
          let frozen;
          try { frozen=tabStore.getItem('pyq.submit.'+testId); } catch {}
          if (frozen) {
            const result=await apiFetch('/api/attempts',{method:'POST',body:frozen});
            tabStore.removeItem('pyq.submit.'+testId);
            forgetDraft(testId);
            navigate(result.practice ? result.returnPath : '/analysis/'+result.attemptId,{replace:true});
            return;
          }
        }
        const fetchUrl =
          `/api/tests/${encodeURIComponent(testId)}` +
          (sectionParam ? `?section=${encodeURIComponent(sectionParam)}` : '');
        const testQueryKey = sectionParam ? ['test-detail', testId, sectionParam] : ['test-detail', testId];
        const testData = await queryClient.fetchQuery({
          queryKey: testQueryKey,
          queryFn: () => apiFetch(fetchUrl),
          staleTime: 0,
        });
        if (cancelled) return;

        const cp = testData.companion;
        setNeedsSetup(!cp && !isAnalysisRoute);
        setCompanion(cp || null);
        if (cp && !isAnalysisRoute && cp.attemptId) {
          navigate(`/analysis/${encodeURIComponent(cp.attemptId)}`, {replace:true});
          return;
        }
        if (cp && !isAnalysisRoute && cp.status !== 'in_progress') {
          throw new Error('This scheduled mock is no longer active.');
        }
        if (cp && !isAnalysisRoute) {
          if(cp.language) setCurrentLang(cp.language);
          setMode('test');
          deadlineRef.current = Date.now() + Math.max(0, Date.parse(cp.expiresAt)-Date.parse(cp.serverNow));
          setRemaining(Math.max(0, Math.ceil((deadlineRef.current-Date.now())/1000)));
        }
        collectionMock.current=!!testData.collectionMock;
        setCanRetry(testData.canRetry!==false);
        if(!isAnalysisRoute && testData.canRetry===false) throw new Error('This mock is no longer available. Your results are still in Attempted Tests.');
        setIsMockTest(Boolean(testData.isMockTest));
        let loadedQuestions = Array.isArray(testData.questions) ? testData.questions : [];
        if (loadedQuestions.length === 0) {
          setLoadError('This test has no questions.');
          setLoading(false);
          return;
        }

        let attemptData = null;
        if (isAnalysisRoute && attemptParam) {
          attemptData = await queryClient.fetchQuery({
            queryKey: ['attempt-detail', attemptParam],
            queryFn: () => apiFetch(`/api/attempts/${encodeURIComponent(attemptParam)}`),
            staleTime: cp ? 0 : 5 * 60_000,
          });
          if (cancelled) return;
          if (cp?.pyq) {
            const h=await apiFetch('/api/tests/'+testId+'/attempts');
            if(cancelled) return;
            setPyqHistory(h.attempts);
          }
          if (cp) setCompanion(attemptData.companion || cp);
          if (attemptData.testId !== testId) throw new Error('Attempt does not match this test.');
          if (cp && !cp.attemptId) throw new Error('Submit this mock before viewing the solution.');

          if (attemptData.sectionName) {
            const secQs = loadedQuestions.filter((q) => q.sectionName === attemptData.sectionName);
            if (secQs.length > 0) loadedQuestions = secQs;
          } else if (
            Array.isArray(attemptData.answers) &&
            attemptData.answers.length > 0 &&
            attemptData.answers.length < loadedQuestions.length
          ) {
            const ansQIds = new Set(attemptData.answers.map((a) => a.questionId));
            const matchingQs = loadedQuestions.filter((q) => ansQIds.has(q.questionId));
            if (matchingQs.length === attemptData.answers.length) {
              loadedQuestions = matchingQs;
            }
          }
        }

        const len = loadedQuestions.length;
        const initUserAnswers = new Array(len).fill(null);
        const initReattempt = new Array(len).fill(null);
        const initReview = new Array(len).fill(false);
        const initEverMarked = new Array(len).fill(false);
        const initWatchOut = new Array(len).fill(false);
        const initBookmarks = new Array(len).fill(false);
        const initVisited = new Array(len).fill(false);
        const initTimeSpent = new Array(len).fill(0);

        if (attemptData && Array.isArray(attemptData.answers)) {
          const qIdxMap = {};
          loadedQuestions.forEach((q, idx) => {
            qIdxMap[q.questionId] = idx;
          });
          attemptData.answers.forEach((ans) => {
            const idx = qIdxMap[ans.questionId];
            if (idx === undefined) return;
            initUserAnswers[idx] = ans.selectedAnswer ?? null;
            initEverMarked[idx] = Boolean(ans.wasMarkedReview);
            initWatchOut[idx] = Boolean(ans.isWatchOut);
            initTimeSpent[idx] = Number(ans.timeSpentSeconds) || 0;
          });
        }

        if (cp && !isAnalysisRoute) {
          let pending;
          try { pending=JSON.parse(tabStore.getItem(draftKey(cp.runId))) } catch {}
          const restored=new Map((pending?.answers||[]).map(a=>[a.question_id,a]));
          if(pending) cp.currentIndex=pending.current_index;
          loadedQuestions.forEach((q, i) => {
            const a = restored.get(q.questionId) || cp.answersDraft?.[q.questionId];
            if (!a) return;
            initUserAnswers[i] = a.selected_answer ?? null;
            initReview[i] = Boolean(a.review ?? a.was_marked_review);
            initEverMarked[i] = Boolean(a.was_marked_review);
            initWatchOut[i] = Boolean(a.is_watch_out);
            initTimeSpent[i] = Number(a.time_spent_seconds)||0;
            initVisited[i] = Boolean(a.selected_answer || a.time_spent_seconds);
          });
        }

        // Fetch existing bookmarks from shared React Query cache
        try {
          const bmRes = await queryClient.fetchQuery({
            queryKey: ['bookmarks'],
            queryFn: () => apiFetch('/api/bookmarks'),
            staleTime: 5 * 60_000,
          });
          if (!cancelled && Array.isArray(bmRes?.bookmarks)) {
            const bmIds = new Set(bmRes.bookmarks.map((b) => b.questionId));
            loadedQuestions.forEach((q, idx) => {
              initBookmarks[idx] = bmIds.has(q.questionId);
            });
          }
        } catch {
          // non-fatal
        }

        // Compute initial index supporting both qId and 1-based q
        let startIdx = cp && !isAnalysisRoute ? Math.min(len-1,Math.max(0,cp.currentIndex||0)) : 0;
        if (targetQId) {
          const found = loadedQuestions.findIndex((q) => String(q.questionId) === String(targetQId));
          if (found !== -1) startIdx = found;
        } else if (targetQNum) {
          const parsed = parseInt(targetQNum, 10);
          if (Number.isFinite(parsed) && parsed >= 1 && parsed <= len) {
            startIdx = parsed - 1;
          }
        }

        if (!isAnalysisRoute) {
          initVisited[startIdx] = true;
        }

        // Compute title & section state
        let title = testData.testName || 'Practice Test';
        if (isAnalysisRoute && attemptData) {
          const secName =
            attemptData.sectionName ||
            (loadedQuestions.length > 0 &&
            loadedQuestions[0].sectionName &&
            loadedQuestions.every((q) => q.sectionName === loadedQuestions[0].sectionName)
              ? loadedQuestions[0].sectionName
              : null);
          if (secName && !title.includes(secName)) {
            title += ` [${secName}]`;
          }
        }

        const uniqueSecs = [];
        loadedQuestions.forEach((q) => {
          const s = q.sectionName || 'Default Section';
          if (!uniqueSecs.includes(s)) uniqueSecs.push(s);
        });
        if(cp?.parts && !isAnalysisRoute) {
          const elapsed=(Date.parse(cp.serverNow)-Date.parse(cp.startedAt))/1000;
          const name=cp.parts.find(p=>p.end>elapsed)?.name;
          if(name && loadedQuestions[startIdx]?.sectionName!==name) {
            startIdx=Math.max(0,loadedQuestions.findIndex(q=>q.sectionName===name));
            initVisited[startIdx]=true;
          }
        }
        const initialSection =
          uniqueSecs.length > 1 ? loadedQuestions[startIdx]?.sectionName || uniqueSecs[0] : null;

        setQuestions(loadedQuestions);
        setUserAnswers(initUserAnswers);
        setReattemptAnswers(initReattempt);
        setReviewStatus(initReview);
        setEverMarked(initEverMarked);
        setIsWatchOut(initWatchOut);
        setBookmarkStatus(initBookmarks);
        setVisitedStatus(initVisited);
        setQuestionTimeSpent(initTimeSpent);
        setCurrentIdx(startIdx);
        setActiveSectionName(initialSection);
        setTestTitle(title);
        document.title = `Test Portal - ${title}`;

        if (isAnalysisRoute) {
          setActiveMode('analysis');
          setSubmitted(true);
          setAttemptId(attemptParam);
        } else {
          setActiveMode('normal');
          setSubmitted(false);
          setAttemptId(null);
          setStartedAt(cp?.startedAt || new Date().toISOString());
          if(cp) setTotalTimerSeconds(Math.max(0,Math.floor(cp.durationSeconds-(deadlineRef.current-Date.now())/1000)));
          if(!cp){
          const saved=restoreDraft(location.state?.owner === accountId() ? location.state : null,loadedQuestions);
          if(saved){
            setNeedsSetup(false);
            setUserAnswers(saved.userAnswers);setReviewStatus(saved.reviewStatus);setEverMarked(saved.everMarked);
            setQuestionTimeSpent(saved.questionTimeSpent);setVisitedStatus(saved.visitedStatus);setIsWatchOut(saved.isWatchOut);
            setCurrentIdx(saved.currentIdx);setMode(saved.mode);setIsPaused(saved.isPaused);setTotalTimerSeconds(saved.totalTimerSeconds);
            setCurrentLang(saved.language);setStartedAt(saved.startedAt);if(uniqueSecs.length>1)setActiveSectionName(loadedQuestions[saved.currentIdx].sectionName||"Default Section");
          }
          }
          if (testData.nextAttemptNo) {
            const nextParams = new URLSearchParams(location.search);
            nextParams.set('attemptNo', String(testData.nextAttemptNo));
            navigate(`${location.pathname}?${nextParams.toString()}`, { replace: true });
          }
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err?.message || 'Could not load this test.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
    // Intentionally keyed on route & primary query flags so replaceState for attemptNo doesn't re-fetch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testId, modeParam, attemptParam, sectionParam]);

  const {clearCheckpoint,status:saveStatus}=useCheckpoint(!loading&&!needsSetup&&!loadError&&!submitted&&questions.length>0&&!companion&&!isAnalysisRoute,{
    userAnswers,reviewStatus,everMarked,questionTimeSpent,visitedStatus,currentIdx,isWatchOut,mode,isPaused,totalTimerSeconds,
    ids:questions.map(q=>q.questionId),language:currentLang,startedAt
  });

  // Stopwatch timers (only in normal mode when active, not submitted, not paused)
  useEffect(() => {
    if (needsSetup || loading || loadError || activeMode === 'analysis' || submitted || isPaused || !questions.length) {
      return undefined;
    }
    const timer = setInterval(() => {
      setTotalTimerSeconds((prev) => companion ? Math.max(0,companion.durationSeconds-Math.max(0,Math.ceil((deadlineRef.current-Date.now())/1000))) : prev + 1);
      if(companion) setRemaining(Math.max(0,Math.ceil((deadlineRef.current-Date.now())/1000)));
      setQuestionTimeSpent((prev) => {
        const idx = currentIdxRef.current;
        if (idx < 0 || idx >= prev.length) return prev;
        const copy = [...prev];
        copy[idx] = (copy[idx] || 0) + 1;
        return copy;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [needsSetup, loading, loadError, activeMode, submitted, isPaused, questions.length, companion]);

  // Keep server drafts in request order. A refreshed tab restores the persisted paper and answer map.
  const makeAnswers = () => questions.map((q,i)=>({
    question_id:q.questionId, selected_answer:userAnswers[i]||null, is_correct:false,
    was_marked_review:Boolean(companion?.pyq ? reviewStatus[i] : everMarked[i]),...(companion?.pyq?{review:Boolean(reviewStatus[i])}:{}),is_watch_out:Boolean(isWatchOut[i]),
    time_spent_seconds:questionTimeSpent[i]||0
  }));
  latestDraft.current = {session:companion?.runId,answers:makeAnswers(),current_index:currentIdx,...(companion?.pyq?{language:currentLang}:{})};
  function cacheDraft(runId,payload) {
    try { tabStore.setItem(draftKey(runId),JSON.stringify(payload)); } catch {}
  }
  function queueDraft(release=false,advance=null) {
    if(!companion?.runId || submitted || activeMode==='analysis' || loadError || leaving) return draftQueue.current;
    const payload=latestDraft.current;
    const runId=companion.runId;
    cacheDraft(runId,payload);
    draftQueue.current=draftQueue.current.catch(()=>{}).then(async()=>{
      const res=await apiFetch((companion.pyq?'/api/pyq/runs/':'/api/companion/runs/')+runId+'/draft',{
        method:'PATCH',body:JSON.stringify({answers:payload.answers,current_index:payload.current_index,language:payload.language,release,...(advance?{advance}:{})}),signal:AbortSignal.timeout(12000)
      });
      setDraftError('');
      try {
        if(tabStore.getItem(draftKey(runId))===JSON.stringify(payload)) forgetDraft(runId);
      } catch {}
      if(res.parts && res.expiresAt!==companion.expiresAt && latestDraft.current?.session===runId) {
        const left=Math.max(0,(Date.parse(res.expiresAt)-Date.parse(res.serverNow))/1000);
        const duration=res.parts.at(-1).end;
        deadlineRef.current=Date.now()+left*1000;
        setRemaining(Math.ceil(left));
        setTotalTimerSeconds(Math.floor(duration-left));
        setCompanion(old=>({...old,parts:res.parts,durationSeconds:duration,expiresAt:res.expiresAt}));
      }
      if(res.expired) setRemaining(0);
      if(res.attemptId) navigate('/analysis/'+res.attemptId,{replace:true});
      return res;
    }).catch(err=>{
      if(err.status===409) { forgetDraft(runId);setLoadError(err.message); }
      else setDraftError('Answers not synced. Keep this tab open. Retrying automatically.');
      return null;
    });
    return draftQueue.current;
  }
  useEffect(()=>{
    if(!companion?.runId || loading || submitted || activeMode==='analysis' || leaving || loadError)return;
    cacheDraft(companion.runId,latestDraft.current);
    const t=setTimeout(()=>queueDraft(),150);
    return ()=>clearTimeout(t);
  },[companion?.runId,loading,submitted,activeMode,userAnswers,everMarked,reviewStatus,isWatchOut,currentIdx,currentLang,leaving,loadError]);
  useEffect(()=>{
    if(!companion?.runId || loading || submitted || activeMode==='analysis' || leaving || loadError)return;
    const sync=()=>queueDraft();
    const t=setInterval(sync,5000);
    window.addEventListener('online',sync);
    return ()=>{clearInterval(t);window.removeEventListener('online',sync)};
  },[companion?.runId,loading,submitted,activeMode,leaving,loadError]);
  useEffect(()=>{
    if(!companion?.runId || loading || loadError || submitted || activeMode==='analysis' || remaining>0 || autoSubmitRef.current) return;
    autoSubmitRef.current=true;
    confirmAndSubmitTest();
  },[companion?.runId,loading,submitted,activeMode,remaining]);

  // Close rating popover on outside click & reset per-question UI when currentIdx changes
  useEffect(() => {
    setRatingOpen(false);
    setNoteEditMode(false);
    setNoteForceShowCard(false);
  }, [currentIdx]);

  useEffect(() => {
    if (!ratingOpen) return undefined;
    function handleOutsideClick(e) {
      if (
        ratingPanelRef.current &&
        !ratingPanelRef.current.contains(e.target) &&
        rateBtnRef.current &&
        !rateBtnRef.current.contains(e.target)
      ) {
        setRatingOpen(false);
      }
    }
    document.addEventListener('click', handleOutsideClick);
    return () => document.removeEventListener('click', handleOutsideClick);
  }, [ratingOpen]);

  // Section mapping
  const { sectionNames, sectionMap } = useMemo(() => {
    const map = {};
    questions.forEach((q, idx) => {
      const sec = q.sectionName || 'Default Section';
      if (!map[sec]) map[sec] = [];
      map[sec].push(idx);
    });
    return { sectionNames: Object.keys(map), sectionMap: map };
  }, [questions]);

  const timedParts = !isAnalysisRoute && companion?.pyq ? companion.parts : null;
  const elapsedMs = timedParts ? Math.round(timedParts.at(-1).end*1000)-(deadlineRef.current-Date.now()) : 0;
  const partIndex = timedParts?.findIndex(p=>Math.round(p.end*1000)>elapsedMs) ?? -1;
  const part = timedParts?.[partIndex];
  const nextPart = part && timedParts[partIndex+1];
  const partLeft = part ? Math.max(0,Math.ceil((part.end*1000-elapsedMs)/1000)) : remaining;
  const partIndices = sectionMap[part?.name] || [];
  const partAnswered = partIndices.filter(i=>userAnswers[i]!=null).length;
  const activeTiming = Boolean(part && !submitted);
  useEffect(()=>{
    if(!activeTiming || loading)return;
    const refresh=()=>{
      const left = Math.max(0,Math.ceil((deadlineRef.current-Date.now())/1000));
      setRemaining(left);
      setTotalTimerSeconds(Math.max(0,Math.floor(companion.durationSeconds-left)));
    };
    const timeout=setTimeout(refresh,Math.max(0,part.end*1000-elapsedMs)+10);
    window.addEventListener('focus',refresh);
    return ()=>{clearTimeout(timeout);window.removeEventListener('focus',refresh)};
  },[activeTiming,loading,part,companion]);
  useEffect(()=>{
    setConfirmPart(false);
    if(part && !loading) setSubmitStats(null);
    if(!part || loading || submitted) return;
    const list=sectionMap[part.name];
    if(list?.length && !list.includes(currentIdxRef.current)) {
      setActiveSectionName(part.name);
      setCurrentIdx(list[0]);
      setVisitedStatus(prev=>prev.map((v,i)=>v || i===list[0]));
    }
  },[part?.name,loading,submitted,sectionMap]);

  async function finishSection(){
    if(advancingRef.current || !nextPart)return;
    advancingRef.current=true;
    setAdvancing(true);
    const result=await queueDraft(false,part.name);
    if(result)setConfirmPart(false);
    advancingRef.current=false;
    setAdvancing(false);
  }
  const comparisonMembers = isAnalysisRoute && !isReattemptActive && companion?.members;
  const currentQuestion = questions[currentIdx] || null;

  const questionHtml = useMemo(
    () => buildQuestionHtml(currentQuestion, currentLang),
    [currentQuestion, currentLang]
  );
  const currentOptions = useMemo(
    () => getQuestionOptions(currentQuestion, currentLang),
    [currentQuestion, currentLang]
  );
  const explanationHtml = useMemo(
    () => buildExplanationHtml(currentQuestion),
    [currentQuestion]
  );

  const effectiveAnswer =
    activeMode === 'analysis' && isReattemptActive
      ? reattemptAnswers[currentIdx] ?? null
      : userAnswers[currentIdx] ?? null;

  const showFeedback =
    (activeMode === 'normal' && (submitted || (mode === 'quiz' && effectiveAnswer !== null))) ||
    (activeMode === 'analysis' && (!isReattemptActive || effectiveAnswer !== null));

  const hasExplanation = Boolean(
    currentQuestion &&
      (Array.isArray(currentQuestion.explanationJson)
        ? currentQuestion.explanationJson.length > 0
        : Boolean(currentQuestion.explanation))
  );

  function markVisitedAndGo(idx) {
    if(part && questions[idx]?.sectionName!==part.name) return;
    if (!submitted && activeMode !== 'analysis') {
      setVisitedStatus((prev) => {
        if (prev[idx]) return prev;
        const next = [...prev];
        next[idx] = true;
        return next;
      });
    }
    const targetSec = questions[idx]?.sectionName || 'Default Section';
    if (sectionNames.length > 1 && targetSec && targetSec !== activeSectionName) {
      setActiveSectionName(targetSec);
    }
    setCurrentIdx(idx);
  }

  function switchSection(secName) {
    if(part && secName!==part.name)return;
    setActiveSectionName(secName);
    const list = sectionMap[secName];
    if (list && list.length > 0) {
      markVisitedAndGo(list[0]);
    }
  }

  function matchesFilter(idx, filter) {
    const ans = userAnswers[idx];
    const isAttempted = ans !== null && ans !== undefined;
    const isCorrect = isAttempted && ans === questions[idx]?.correctAnswer;
    if (filter === 'correct') return isCorrect;
    if (filter === 'incorrect') return isAttempted && !isCorrect;
    if (filter === 'unattempted') return !isAttempted;
    if (filter === 'reviewed') return Boolean(everMarked[idx]);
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
    const clamped = Math.max(0, Math.min(questions.length - 1, currentIdx + step));
    markVisitedAndGo(clamped);
  }

  function handleSelectReviewFilter(filter) {
    setReviewFilter(filter);
    for (let i = 0; i < questions.length; i += 1) {
      if (matchesFilter(i, filter)) {
        markVisitedAndGo(i);
        return;
      }
    }
  }

  function sectionClosed(){
    if(!part)return Boolean(timedParts);
    const elapsed=timedParts.at(-1).end-(deadlineRef.current-Date.now())/1000;
    return advancingRef.current || elapsed>=part.end || questions[currentIdx]?.sectionName!==part.name;
  }

  function selectAnswer(key) {
    if(sectionClosed())return;
    if (activeMode === 'analysis') {
      if (!isReattemptActive) return;
      if (reattemptAnswers[currentIdx] !== null) return;
      setReattemptAnswers((prev) => {
        const next = [...prev];
        next[currentIdx] = key;
        return next;
      });
    } else {
      if (submitting || submitted || (companion?.pyq && Date.now()>=deadlineRef.current)) return;
      setUserAnswers((prev) => {
        const next = [...prev];
        next[currentIdx] = key;
        return next;
      });
    }
  }

  function handleClearOption() {
    if(sectionClosed())return;
    if (activeMode === 'analysis') {
      if (!isReattemptActive) return;
      setReattemptAnswers((prev) => {
        const next = [...prev];
        next[currentIdx] = null;
        return next;
      });
    } else {
      if (submitted || submitting) return;
      setUserAnswers((prev) => {
        const next = [...prev];
        next[currentIdx] = null;
        return next;
      });
    }
  }

  function toggleReview() {
    if(sectionClosed())return;
    if (submitted || activeMode === 'analysis') return;
    setReviewStatus((prev) => {
      const next = [...prev];
      const nextVal = !next[currentIdx];
      next[currentIdx] = nextVal;
      if (nextVal) {
        setEverMarked((em) => {
          const emCopy = [...em];
          emCopy[currentIdx] = true;
          return emCopy;
        });
      }
      return next;
    });
  }

  async function toggleWatchOut() {
    const nextVal = !isWatchOut[currentIdx];
    setIsWatchOut((prev) => {
      const next = [...prev];
      next[currentIdx] = nextVal;
      return next;
    });

    if (attemptId !== null && currentQuestion) {
      try {
        await apiFetch(
          `/api/attempts/${encodeURIComponent(attemptId)}/answers/${encodeURIComponent(currentQuestion.questionId)}/watch-out`,
          {
            method: 'PATCH',
            body: JSON.stringify({ isWatchOut: nextVal }),
          }
        );
        queryClient.invalidateQueries({ queryKey: ['attempt-detail', String(attemptId)] });
      } catch (err) {
        console.error('Watch-out PATCH error:', err);
      }
    }
  }

  async function toggleBookmark() {
    if (!currentQuestion) return;
    try {
      const data = await apiFetch('/api/bookmarks/toggle', {
        method: 'POST',
        body: JSON.stringify({
          questionId: currentQuestion.questionId,
          userId: 1,
          testId,
        }),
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
      console.error('Bookmark toggle error:', err);
    }
  }

  async function handleSaveNote() {
    const text = noteDraft.trim();
    if (!text || !currentQuestion) return;
    setSavingNote(true);
    try {
      await apiFetch(`/api/questions/${encodeURIComponent(currentQuestion.questionId)}/notes`, {
        method: 'PUT',
        body: JSON.stringify({ userAddedExplanation: text }),
      });
      const nowIso = new Date().toISOString();
      setQuestions((prev) =>
        prev.map((q, idx) =>
          idx === currentIdx
            ? { ...q, userAddedExplanation: text, userAddedExplanationUpdatedAt: nowIso }
            : q
        )
      );
      queryClient.invalidateQueries({ queryKey: ['test-detail', testId] });
      setNoteEditMode(false);
      setNoteForceShowCard(false);
    } catch (err) {
      console.error('Failed to save note:', err);
      window.alert('Failed to save note. Please try again.');
    } finally {
      setSavingNote(false);
    }
  }

  async function handleDeleteNote() {
    if (!currentQuestion || !window.confirm('Are you sure you want to delete this note?')) return;
    try {
      await apiFetch(`/api/questions/${encodeURIComponent(currentQuestion.questionId)}/notes`, {
        method: 'PUT',
        body: JSON.stringify({ userAddedExplanation: null }),
      });
      setQuestions((prev) =>
        prev.map((q, idx) =>
          idx === currentIdx
            ? { ...q, userAddedExplanation: null, userAddedExplanationUpdatedAt: null }
            : q
        )
      );
      queryClient.invalidateQueries({ queryKey: ['test-detail', testId] });
      setNoteEditMode(false);
      setNoteForceShowCard(false);
    } catch (err) {
      console.error('Failed to delete note:', err);
    }
  }

  async function handleSaveRating() {
    if (!currentQuestion) return;
    setSavingRating(true);
    try {
      await apiFetch(`/api/questions/${encodeURIComponent(currentQuestion.questionId)}/rating`, {
        method: 'PUT',
        body: JSON.stringify({ userGivenRating: Number(ratingVal) }),
      });
      const nowIso = new Date().toISOString();
      setQuestions((prev) =>
        prev.map((q, idx) =>
          idx === currentIdx
            ? { ...q, userGivenRating: Number(ratingVal), userGivenRatingUpdatedAt: nowIso }
            : q
        )
      );
      queryClient.invalidateQueries({ queryKey: ['test-detail', testId] });
      setRatingOpen(false);
    } catch (err) {
      console.error('Failed to save rating:', err);
    } finally {
      setSavingRating(false);
    }
  }

  function handleToggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch((err) => {
        console.error('Fullscreen error:', err);
      });
    } else {
      document.exitFullscreen?.();
    }
  }

  function handleReattemptToggle(checked) {
    setIsReattemptActive(checked);
    if (checked) {
      setReattemptAnswers((prev) => {
        const next = [...prev];
        next[currentIdx] = null;
        return next;
      });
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
      timeRemaining: formatHMS(companion ? remaining : totalTimerSeconds),
    });
  }

  async function confirmAndSubmitTest() {
    setSubmitting(true);
    setDraftError('');
    if (companion || isPracticeRevision) setSubmitted(true);
    setSubmitStats(null);

    if (isPracticeRevision && !companion) {
      await clearCheckpoint();
      setFallbackReview(true);
      setReviewFilter('all');
      setCurrentIdx(0);
      setSubmitting(false);
      return;
    }

    const answersPayload = questions.map((q, i) => {
      let ans = userAnswers[i];
      if (Array.isArray(ans)) ans = JSON.stringify(ans);
      return {
        questionId: q.questionId,
        selectedAnswer: ans,
        isCorrect: checkCorrectness(q, userAnswers[i]),
        wasMarkedReview: companion?.pyq ? reviewStatus[i] : everMarked[i],
        isWatchOut: isWatchOut[i],
        timeSpentSeconds: questionTimeSpent[i],
      };
    });

    const currentSec =
      sectionParam || (sectionNames.length === 1 && sectionNames[0] !== 'Default Section' ? sectionNames[0] : null);

    try {
      const body=JSON.stringify({testId,startedAt,timeTaken:totalTimerSeconds,section:currentSec,
        answers:answersPayload,autoExpired:Boolean(companion?.pyq && autoSubmitRef.current)});
      if(companion && !companion.pyq) await draftQueue.current;
      let data;
      if(companion?.pyq) {
        // Freeze the submission before any network I/O. Retry this same payload, never a later edit.
        try {tabStore.setItem('pyq.submit.'+testId,body)} catch {}
        for (;;) {
          try {
            data=await apiFetch('/api/attempts',{method:'POST',body,signal:AbortSignal.timeout(15000)});
            break;
          } catch(err) {
            if(err.status && err.status<500) {
              tabStore.removeItem('pyq.submit.'+testId);
              setLoadError(err.message);
              return;
            }
            setDraftError('Answers locked. Waiting for connection to submit. Keep this tab open.');
            await new Promise(resolve=>setTimeout(resolve,3500));
          }
        }
        try {tabStore.removeItem('pyq.submit.'+testId)} catch {}
        if(data.practice) {
          forgetDraft(testId);
          queryClient.invalidateQueries({queryKey:['pyq-tests']});
          navigate(data.returnPath,{replace:true});
          return;
        }
      } else {
        data=await apiFetch('/api/attempts',{method:'POST',body,signal:AbortSignal.timeout(30000)});
      }
      const savedAttemptId = data?.attemptId;
      if (savedAttemptId) {
        if (!companion) {
          setSubmitted(true);
          await clearCheckpoint();
        }
        if(companion)forgetDraft(companion.runId);
        queryClient.invalidateQueries({ queryKey: ['dashboard-stats'] });
        queryClient.invalidateQueries({ queryKey: ['dashboard-insights'] });
        queryClient.invalidateQueries({ queryKey: ['dashboard-recent'] });
        queryClient.invalidateQueries({ queryKey: ['user-attempts'] });
        queryClient.invalidateQueries({ queryKey: ['mock-tests'] });
        queryClient.invalidateQueries({ queryKey: ['pyq-tests'] });
        await queryClient.invalidateQueries({ queryKey: ['test-detail', testId] });
        if(companion && !companion.pyq) queryClient.invalidateQueries({queryKey:['companion-dashboard']});
        queryClient.invalidateQueries({ queryKey: ['test-attempts-history', testId] });
        navigate(`/analysis/${encodeURIComponent(savedAttemptId)}`);
        return;
      }
      throw new Error('Submission was not confirmed. Please retry.');
    } catch (err) {
      setSubmitted(false);
      setDraftError(err.message || 'Submission failed. Retry.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGenerateMoreQuestions() {
    const payloadStr = tabStore.getItem('revisionPracticePayload:' + testId);
    if (!payloadStr) {
      window.alert('Could not find revision filters. Please start a new revision session.');
      return;
    }
    let payload;
    try {
      payload = JSON.parse(payloadStr);
    } catch {
      window.alert('Invalid revision filters. Please start a new revision session.');
      return;
    }
    payload.excludeQuestionIds = questions.map((q) => q.questionId);
    setGeneratingMore(true);
    try {
      const data = await apiFetch('/api/generate-revision-questions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!data?.questions || data.questions.length === 0) {
        window.alert('No more questions available for this timeframe!');
        return;
      }
      const oldLen = questions.length;
      const newCount = data.questions.length;
      setQuestions((prev) => prev.concat(data.questions));
      setUserAnswers((prev) => prev.concat(new Array(newCount).fill(null)));
      setReattemptAnswers((prev) => prev.concat(new Array(newCount).fill(null)));
      setReviewStatus((prev) => prev.concat(new Array(newCount).fill(false)));
      setEverMarked((prev) => prev.concat(new Array(newCount).fill(false)));
      setIsWatchOut((prev) => prev.concat(new Array(newCount).fill(false)));
      setBookmarkStatus((prev) => prev.concat(new Array(newCount).fill(false)));
      setVisitedStatus((prev) => prev.concat(new Array(newCount).fill(false)));
      setQuestionTimeSpent((prev) => prev.concat(new Array(newCount).fill(0)));
      setCurrentIdx(oldLen);
    } catch (err) {
      console.error(err);
      window.alert(err?.message || 'Could not load more questions.');
    } finally {
      setGeneratingMore(false);
    }
  }

  // Palette computations
  const paletteIndices = useMemo(() => {
    if (activeSectionName && sectionMap[activeSectionName]) {
      return sectionMap[activeSectionName];
    }
    return questions.map((_, idx) => idx);
  }, [activeSectionName, sectionMap, questions]);

  const paletteStats = useMemo(() => {
    let correctCnt = 0;
    let incorrectCnt = 0;
    let reviewCnt = 0;
    let unattemptedCnt = 0;

    const nodes = paletteIndices.map((qIdx, pos) => {
      const ans = userAnswers[qIdx];
      const classes = ['palette-node'];
      if (qIdx === currentIdx) classes.push('active');

      if (submitted || activeMode === 'analysis') {
        if(everMarked[qIdx]) {
          classes.push('was-reviewed');
          reviewCnt++;
        }
        if (ans !== null && ans !== undefined) {
          if (ans === questions[qIdx]?.correctAnswer) {
            classes.push('correct');
            correctCnt += 1;
          } else {
            classes.push('incorrect');
            incorrectCnt += 1;
          }
        } else {
          classes.push('skipped');
          unattemptedCnt += 1;
        }
      } else if (reviewStatus[qIdx]) {
        classes.push('reviewed');
        reviewCnt += 1;
      } else if (ans !== null && ans !== undefined) {
        classes.push('attempted');
        if (mode === 'quiz') {
          if (ans === questions[qIdx]?.correctAnswer) {
            classes.push('correct');
            correctCnt += 1;
          } else {
            classes.push('incorrect');
            incorrectCnt += 1;
          }
        }
      } else {
        if (visitedStatus[qIdx]) classes.push('not-answered');
        unattemptedCnt += 1;
      }

      if (bookmarkStatus[qIdx]) classes.push('bookmarked');
      if (isWatchOut[qIdx] && !everMarked[qIdx]) classes.push('watched');

      return {
        qIdx,
        label: activeSectionName && sectionMap[activeSectionName] ? pos + 1 : qIdx + 1,
        className: classes.join(' '),
      };
    });

    const showCounts = mode === 'quiz' || submitted || activeMode === 'analysis';
    return {
      nodes,
      correctCnt: showCounts ? correctCnt : '-',
      incorrectCnt: showCounts ? incorrectCnt : '-',
      reviewCnt,
      unattemptedCnt,
    };
  }, [
    paletteIndices,
    userAnswers,
    currentIdx,
    submitted,
    activeMode,
    questions,
    visitedStatus,
    reviewStatus,
    everMarked,
    mode,
    bookmarkStatus,
    isWatchOut,
    activeSectionName,
    sectionMap,
  ]);

  if(loading)return <TestSkeleton/>;
  if(needsSetup&&!loadError&&currentQuestion)return <ExamSetup key={testId} title={testTitle} questions={questions}
    practice={isPracticeRevision} onBegin={async lang=>{
      if(startingMock.current)return;
      if(collectionMock.current){
        startingMock.current=true;
        try{await apiFetch('/api/mock-session/'+encodeURIComponent(testId)+'/begin',{method:'POST'})}
        catch(err){setLoadError(err.message);return}
        finally{startingMock.current=false}
      }
      setCurrentLang(lang);
      setStartedAt(new Date().toISOString());
      setNeedsSetup(false);
    }}/>;

  if (loadError || !currentQuestion) {
    return (
      <div
        className="tr-shell"
        style={{ alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 }}
      >
        <div style={{ fontSize: '1.05rem', fontWeight: 600, color: '#ef4444' }}>
          {loadError || 'This test has no questions.'}
        </div>
        <button type="button" className="action-btn" onClick={() => navigate('/')}>
          Back to Home
        </button>
      </div>
    );
  }

  const isInAnalysisOrReview = activeMode === 'analysis' || fallbackReview;
  const canClear =
    (activeMode === 'normal' && !submitted) || (activeMode === 'analysis' && isReattemptActive);

  let modeTagText = 'Test Mode (Feedback at End)';
  if (activeMode === 'analysis') modeTagText = 'Analysis Mode';
  else if (fallbackReview) modeTagText = 'Analysis Mode (not saved)';
  else if (mode === 'quiz') modeTagText = 'Quiz Mode (Instant Feedback)';

  const showUserNotesCard =
    showFeedback &&
    hasExplanation &&
    activeMode === 'analysis' &&
    (Boolean(currentQuestion.userAddedExplanation) || noteEditMode || noteForceShowCard);

  return (
    <div className={`tr-shell ${isInAnalysisOrReview ? 'analysis-mode' : ''}`}>
      <header className="test-header">
        <div className="header-left">
          {isAnalysisRoute && pyqHistory.length>1 && <select aria-label="Attempt history" value={attemptParam}
            onChange={e=>navigate('/tests/'+e.target.value+'?mode=analysis&attemptId='+e.target.value)}>
            {pyqHistory.map(a=><option key={a.attemptId} value={a.attemptId}>Attempt {a.attemptNo} · {a.score}</option>)}
          </select>}
          <div className="header-title-main" title={testTitle}>
            {testTitle}
          </div>
        </div>

        <div className="header-center">
          <div className="timer-container">
            <div className="timer-label">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>{' '}
              {part ? 'SECTION TIME LEFT' : companion ? 'TIME LEFT' : 'TIME'}
            </div>
            <div className="timer-value">
              {activeMode === 'analysis' ? 'Analysis' : formatHMS(companion ? partLeft : totalTimerSeconds)}
            </div>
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

          {!isInAnalysisOrReview && !companion && (
            <div className="mode-toggle">
              {isMockTest && (
                <button
                  type="button"
                  className={`mode-btn ${mode === 'quiz' ? 'active' : ''}`}
                  onClick={() => setMode('quiz')}
                >
                  Quiz
                </button>
              )}
              <button
                type="button"
                className={`mode-btn ${mode === 'test' ? 'active' : ''}`}
                onClick={() => setMode('test')}
              >
                Test
              </button>
            </div>
          )}

          <button type="button" className="fullscreen-btn" onClick={handleToggleFullscreen}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
            </svg>{' '}
            Fullscreen
          </button>

          {!isInAnalysisOrReview && !companion && (
            <button
              type="button"
              className="header-pause-btn"
              onClick={() => {
                if (!submitted) setIsPaused(true);
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="6" y="4" width="4" height="16" />
                <rect x="14" y="4" width="4" height="16" />
              </svg>{' '}
              Pause
            </button>
          )}
        </div>
      </header>

      {companion?.practice && <div role="status" style={{padding:6,textAlign:'center'}}>
        Practice only · Answer key or marking information incomplete. No score or report will be saved.
      </div>}
      {saveStatus && <small role="status">{saveStatus}</small>}
      {draftError && <div role="alert" style={{padding:8,color:"#b45309",textAlign:"center"}}>{draftError}</div>}

      {(sectionNames.length > 1 || companion?.pyq) && (
        <div className="test-section-bar">
          <div className="section-bar-left">
            <span className="sections-label">SECTIONS |</span>
            <div className="section-tabs">
              {sectionNames.map((secName) => (
                <button
                  key={secName}
                  disabled={Boolean(part && secName!==part.name)}
                  type="button"
                  className={`section-tab-btn ${activeSectionName === secName ? 'active' : ''}`}
                  onClick={() => switchSection(secName)}
                >
                  {secName}
                </button>
              ))}
            </div>
          </div>
          <div className="section-bar-right">
            <div className="lang-selector-wrap">
              <label htmlFor="lang-select">View in</label>
              <select
                id="lang-select"
                className="lang-select"
                value={currentLang}
                onChange={(e) => setCurrentLang(e.target.value)}
              >
                <option value="en">English</option>
                <option value="hi">Hindi</option>
              </select>
            </div>
          </div>
        </div>
      )}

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
          {isInAnalysisOrReview && (
            <div className="analysis-filters">
              {[
                { key: 'all', label: 'All Questions' },
                { key: 'incorrect', label: 'Incorrect Only' },
                { key: 'unattempted', label: 'Unattempted Only' },
                { key: 'correct', label: 'Correct Only' },
                { key: 'reviewed', label: 'Marked for Review Only' },
                { key: 'watchout', label: 'Watch Out Only' },
              ].map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  className={`filter-chip ${reviewFilter === chip.key ? 'active' : ''}`}
                  onClick={() => handleSelectReviewFilter(chip.key)}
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
                {comparisonMembers && <MemberMenu members={comparisonMembers}/>}
              </div>

              <div className="question-header">
                <div className="question-header-left">
                  <span className="q-num-display">
                    Question {part ? partIndices.indexOf(currentIdx)+1 : currentIdx+1} of {part ? partIndices.length : questions.length}
                  </span>
                  <span className="q-mode-tag">{modeTagText}</span>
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
                    ref={rateBtnRef}
                    type="button"
                    className={`header-action-btn rate-btn ${currentQuestion.userGivenRating ? 'active' : ''}`}
                    onClick={() => {
                      if (!ratingOpen) {
                        setRatingVal(currentQuestion.userGivenRating || 15);
                      }
                      setRatingOpen((v) => !v);
                    }}
                  >
                    {currentQuestion.userGivenRating
                      ? `⭐ ${currentQuestion.userGivenRating}/100`
                      : '⭐ Rate'}
                  </button>

                  <button
                    type="button"
                    className="header-action-btn hp-btn-add"
                    onClick={() => setHandPickQId(currentQuestion.questionId)}
                  >
                    ✍+ Hand Pick
                  </button>

                  {ratingOpen && (
                    <div ref={ratingPanelRef} className="rating-panel">
                      <input
                        type="range"
                        className="rating-slider"
                        min="1"
                        max="100"
                        value={ratingVal}
                        onChange={(e) => setRatingVal(Number(e.target.value))}
                      />
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>{ratingVal}</span>
                        <button
                          type="button"
                          className="action-btn"
                          style={{ padding: '4px 12px', fontSize: '0.8rem', borderRadius: 20 }}
                          disabled={savingRating}
                          onClick={handleSaveRating}
                        >
                          {savingRating ? 'Saving...' : 'Save'}
                        </button>
                      </div>
                      <div className="rating-panel-arrow" />
                    </div>
                  )}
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
                    (activeMode === 'analysis'
                      ? !isReattemptActive || reattemptAnswers[currentIdx] !== null
                      : showFeedback);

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
                      {comparisonMembers && <Votes members={comparisonMembers} qid={currentQuestion.questionId} option={opt.id}/>}
                    </button>
                  );
                })}
              </div>

              {comparisonMembers && <Votes members={comparisonMembers} qid={currentQuestion.questionId} option={null}/>}
              <div className="time-spent-tag">
                Time spent on this question: {questionTimeSpent[currentIdx] || 0}s
              </div>
            </div>

            {showUserNotesCard && (
              <div className="user-notes-card">
                <div className="notes-header-title">
                  <span>Your Notes</span>
                </div>

                {noteEditMode ? (
                  <div>
                    <textarea
                      className="user-note-textarea"
                      rows={4}
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="Add your notes here..."
                      autoFocus
                    />
                    <div style={{ marginTop: 8, display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="action-btn secondary"
                        style={{ padding: '6px 12px', fontSize: '0.9rem' }}
                        onClick={() => {
                          setNoteEditMode(false);
                          if (!currentQuestion.userAddedExplanation) {
                            setNoteForceShowCard(false);
                          }
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="action-btn"
                        style={{ padding: '6px 12px', fontSize: '0.9rem' }}
                        disabled={savingNote}
                        onClick={handleSaveNote}
                      >
                        {savingNote ? 'Saving...' : 'Save Note'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="user-note-box">
                    <div className="user-note-actions">
                      <button
                        type="button"
                        className="icon-btn"
                        title="Edit Note"
                        onClick={() => {
                          setNoteDraft(currentQuestion.userAddedExplanation || '');
                          setNoteEditMode(true);
                        }}
                      >
                        ✎
                      </button>
                      <button
                        type="button"
                        className="icon-btn delete"
                        title="Delete Note"
                        onClick={handleDeleteNote}
                      >
                        🗑
                      </button>
                    </div>
                    <div className="user-note-text">{currentQuestion.userAddedExplanation}</div>
                    {currentQuestion.userAddedExplanationUpdatedAt && (
                      <div className="user-note-timestamp">
                        Last edited: {new Date(currentQuestion.userAddedExplanationUpdatedAt).toLocaleString()}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {showFeedback && hasExplanation && (
              <div className="meaning-card">
                <div className="meaning-header-title">
                  <span>Explanation</span>
                  {activeMode === 'analysis' &&
                    !currentQuestion.userAddedExplanation &&
                    !noteEditMode &&
                    !noteForceShowCard && (
                      <button
                        type="button"
                        className="add-note-btn"
                        onClick={() => {
                          setNoteDraft('');
                          setNoteForceShowCard(true);
                          setNoteEditMode(true);
                        }}
                      >
                        + Add Note
                      </button>
                    )}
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
                disabled={part ? currentIdx===partIndices[0] : currentIdx===0}
                onClick={() => navigateQuestion(-1)}
              >
                Previous
              </button>
              {activeMode !== 'analysis' && (
                <button
                  type="button"
                  className={`action-btn review-btn ${reviewStatus[currentIdx] ? 'marked' : ''}`}
                  onClick={toggleReview}
                >
                  {reviewStatus[currentIdx] ? 'Unmark Review' : 'Mark for Review'}
                </button>
              )}
            </div>

            {canRetry && activeMode === 'analysis' && (
              <div className="reattempt-toggle-box">
                <span className="reattempt-label">Re-attempt Questions</span>
                <label className="switch-label">
                  <input
                    type="checkbox"
                    checked={isReattemptActive}
                    onChange={(e) => handleReattemptToggle(e.target.checked)}
                  />
                  <span className="slider" />
                </label>
              </div>
            )}

            <div className="nav-right-group">
              {canClear && (
                <button type="button" className="action-btn secondary" onClick={handleClearOption}>
                  Clear Option
                </button>
              )}
              <button
                type="button"
                className="action-btn"
                disabled={part ? currentIdx===partIndices.at(-1) : currentIdx===questions.length-1}
                onClick={() => navigateQuestion(1)}
              >
                {part?'Save & Next':'Next'}
              </button>
            </div>
          </div>
        </main>

        <aside className="test-palette-sidebar">
          <div className="score-stats">
            <div className="stat-badge">
              <span className="badge-square badge-green">{activeTiming?partAnswered:paletteStats.correctCnt}</span> {activeTiming?'Answered':'Correct'}
            </div>
            <div className="stat-badge">
              <span className="badge-square badge-red">{activeTiming?partIndices.filter(i=>visitedStatus[i] && !userAnswers[i]).length:paletteStats.incorrectCnt}</span> {activeTiming?'Skipped':'Incorrect'}
            </div>
            <div className="stat-badge">
              <span className="badge-square badge-purple">{paletteStats.reviewCnt}</span> Reviewed
            </div>
            <div className="stat-badge">
              <span className="badge-square badge-white">{activeTiming?partIndices.filter(i=>!visitedStatus[i]).length:paletteStats.unattemptedCnt}</span> Remaining
            </div>
          </div>

          <div className="palette-title">QUESTION PALETTE</div>

          <div className="palette-grid">
            {paletteStats.nodes.filter(node=>reviewFilter!=='reviewed'||everMarked[node.qIdx]).map((node) => (
              <div
                key={node.qIdx}
                className={node.className}
                title={everMarked[node.qIdx]?'Marked for review':undefined}
                onClick={() => markVisitedAndGo(node.qIdx)}
              >
                {node.label}
              </div>
            ))}
          </div>

          <div className="tr-sidebar-footer">
            {companion && !isInAnalysisOrReview && (
              <button type="button" className="action-btn" disabled={submitting || leaving}
                style={{width:'100%',padding:'8px 12px',fontSize:'0.88rem'}}
                onClick={async()=>{
                  setLeaving(true);
                  const saved=await queueDraft(true);
                  if(saved && !saved.expired && !saved.attemptId) {
                    if(companion.pyq) queryClient.invalidateQueries({queryKey:['pyq-tests']});
                    navigate(companion.returnPath||(companion.pyq?'/previous-year':'/companion'));
                  }
                  else setLeaving(false);
                }}>{leaving?'Saving…':companion.pyq?'Save & return':'Save & return to Companion'}</button>
            )}
            {nextPart && activeTiming && <button type="button" className="action-btn next-section"
              disabled={leaving||advancing} onClick={()=>setConfirmPart(true)}>Next Section →</button>}
            {!isInAnalysisOrReview && (
              <button
                type="button"
                className="action-btn submit-btn"
                style={{ width: '100%', padding: '8px 12px', fontSize: '0.88rem' }}
                disabled={submitting || leaving}
                onClick={openConfirmSubmit}
              >
                {submitting ? 'Submitting…' : 'Submit Test'}
              </button>
            )}

            {isPracticeRevision && !companion && activeMode === 'normal' && (
              <button
                type="button"
                className="action-btn generate-more-btn"
                style={{ width: '100%', padding: '8px 12px', fontSize: '0.88rem' }}
                disabled={fallbackReview || submitting || generatingMore}
                onClick={handleGenerateMoreQuestions}
              >
                {generatingMore ? 'Generating...' : 'Generate More'}
              </button>
            )}

            {activeMode === 'analysis' && attemptId && (
              <button
                type="button"
                className="action-btn analysis-back-btn"
                style={{ width: '100%', padding: '8px 12px', fontSize: '0.88rem' }}
                onClick={() => navigate(`/analysis/${encodeURIComponent(attemptId)}`)}
              >
                Back to Report
              </button>
            )}

            {fallbackReview && (
              <button
                type="button"
                className="action-btn secondary secondary-home-btn"
                style={{ width: '100%', padding: '8px 12px', fontSize: '0.88rem' }}
                onClick={() => navigate('/')}
              >
                Back to Home
              </button>
            )}
          </div>
        </aside>
      </div>

      {confirmPart && nextPart && activeTiming && <div className="sm-modal-overlay">
        <div className="sm-modal-card pyq-confirm" role="dialog" aria-modal="true" aria-label="Section summary">
          <div className="sm-modal-header">SECTION SUMMARY
            <button className="rm-close-btn" aria-label="Close" disabled={advancing} onClick={()=>setConfirmPart(false)}>×</button>
          </div>
          <div className="sm-modal-body">
            <p>Finish {part.name}?</p>
            <div className="sm-stats-grid">
              {[[partIndices.length,'Total Questions',''],[partAnswered,'Answered','sm-stat-answered'],[partIndices.length-partAnswered,'Unanswered','sm-stat-not-answered']].map(([value,label,style])=>
                <div key={label} className="sm-stat-box"><div className={'sm-stat-val '+style}>{value}</div><div className="sm-stat-lbl">{label}</div></div>)}
            </div>
            <div className="section-warning">You’ll lose the remaining {formatHMS(partLeft).replace(/^00:/,"")} and won’t be able to return to this section.</div>
            <p>Next section: {nextPart.name} · {nextPart.seconds%60 ? formatHMS(nextPart.seconds) : (nextPart.seconds/60)+' min'}</p>
            {draftError && <p role="alert">{draftError}</p>}
            <div className="section-actions">
              <button className="action-btn secondary" disabled={advancing} onClick={()=>setConfirmPart(false)}>Cancel</button>
              <button className="action-btn" disabled={advancing} onClick={finishSection}>{advancing?'Saving…':'Next Section →'}</button>
            </div>
          </div>
        </div>
      </div>}
      <SubmitSummaryModal
        open={Boolean(submitStats)}
        stats={submitStats}
        submitting={submitting}
        onCancel={() => setSubmitStats(null)}
        onConfirm={confirmAndSubmitTest}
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
