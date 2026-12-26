import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import '../styles/companion.css';
import {CompanionDayStrip,MODE_ICON,invalidateCompanion} from '../components/CompanionActivityDetails';
import {CompanionDayEditorPage} from './CompanionDayEditorPage';


const DOW_SHORT = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DOW_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function toIsoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function fmtMinute(m) {
  if (m >= 1440) return '12:00 AM';
  const h24 = Math.floor(m / 60) % 24;
  const mins = m % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return mins === 0 ? `${h12} ${suffix}` : `${h12}:${String(mins).padStart(2, '0')} ${suffix}`;
}

function fmtShortNow(d) {
  const h24 = d.getHours();
  const mins = d.getMinutes();
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${suffix}`;
}

function getMockWindowStatus(blockDateIso, startMin, endMin, now) {
  const todayIso = toIsoDate(now);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  if (blockDateIso < todayIso) return 'ended';
  if (blockDateIso > todayIso) return 'locked';
  if (nowMin < startMin) return 'locked';
  if (nowMin >= endMin) return 'ended';
  return 'open';
}

function layoutLanes(blocks){
  const groups=[];let group=[],end=-1;
  for(const b of [...blocks].sort((a,b)=>a.start_minute-b.start_minute||a.end_minute-b.end_minute)){
    if(group.length&&b.start_minute>=end){groups.push(group);group=[];end=-1;}
    group.push(b);end=Math.max(end,b.end_minute);
  }
  if(group.length)groups.push(group);
  const result=new Map();
  for(const rows of groups){
    const ends=[], assigned=[];
    for(const b of rows){let lane=ends.findIndex(t=>t<=b.start_minute);if(lane<0)lane=ends.length;ends[lane]=b.end_minute;assigned.push([b.block_id,lane]);}
    for(const [id,lane] of assigned)result.set(id,{lane,lanes:ends.length});
  }
  return result;
}

export function CompanionCalendarPage({globalMode=false}={}) {
  const { planId:routePlanId } = useParams();
  const planId=globalMode?'global':routePlanId;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const calBodyRef = useRef(null);
  const peopleInputRef = useRef(null);
  const hasCenteredRef = useRef(false);

  const [now, setNow] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), n.getDate());
  });
  const [miniMonthDate, setMiniMonthDate] = useState(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), 1);
  });

  const [viewMode, setViewMode] = useState('week');
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(true);
  const [activeRailTab, setActiveRailTab] = useState(null);
  const [selectedBlockId,setSelectedBlockId]=useState(null);
  const [selectedSegment,setSelectedSegment]=useState(null);
  const [editor,setEditor]=useState(null);
  const [lastPanel,setLastPanel]=useState('activity');
  const [hoverBlock,setHoverBlock]=useState(null);
  const [tool,setTool]=useState(null);
  const [backlogDate,setBacklogDate]=useState(toIsoDate(new Date()));
  const [backlogTime,setBacklogTime]=useState('09:00');
  const [filterModes,setFilterModes]=useState([]);
  const [density,setDensity]=useState(52);
  const SLOT_H=density;

  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);

  // Checked overlay plan IDs (besides active plan)
  const [overlayPlanIds, setOverlayPlanIds] = useState(() => new Set());
  const [peopleSearch, setPeopleSearch] = useState('');
  const [peopleMsg, setPeopleMsg] = useState({ text: '', type: '' });

  // Drag state
  const [dragPreview, setDragPreview] = useState(null);

  // Notes & tasks drafts
  const [notesDraft, setNotesDraft] = useState('');
  const [notesSavedMsg, setNotesSavedMsg] = useState('');
  const [newTaskText, setNewTaskText] = useState('');

  // Share inside rail
  const [inviteIdent, setInviteIdent] = useState('');
  const [inviteRole, setInviteRole] = useState('editor');
  const [shareMsg, setShareMsg] = useState({ text: '', type: '' });
  const [copiedLink, setCopiedLink] = useState(false);

  // Modals: New Plan, Add/Edit Block, Mock Test Window
  const [newPlanOpen, setNewPlanOpen] = useState(false);
  const [newPlanTitle, setNewPlanTitle] = useState('');
  const [newPlanInviteRole, setNewPlanInviteRole] = useState('viewer');
  const [creatingPlan, setCreatingPlan] = useState(false);
  const [planErr, setPlanErr] = useState('');

  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingBlockId, setEditingBlockId] = useState(null);
  const [editingVersion, setEditingVersion] = useState(null);
  const [evTitle, setEvTitle] = useState('');
  const [evDate, setEvDate] = useState('');
  const [evColor, setEvColor] = useState('green');
  const [evStartMin, setEvStartMin] = useState(540);
  const [evEndMin, setEvEndMin] = useState(600);
  const [modalSegs, setModalSegs] = useState([
    { mode: 'study', title: '', mock_test_id: '', start_minute: 540, end_minute: 600, notes: '', question_config: null },
  ]);
  const [blockErr, setBlockErr] = useState('');
  const [conflictPrompt, setConflictPrompt] = useState(null);
  const [savingBlock, setSavingBlock] = useState(false);

  const [mockModal, setMockModal] = useState(null);
  const [studyModal, setStudyModal] = useState(null);
  const [launchingMock, setLaunchingMock] = useState(false);

  useEffect(() => {
    if (planId && !globalMode) {
      localStorage.setItem('companion_last_plan', planId);
    }
  }, [planId]);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    function handleOutsideClick() {
      setViewMenuOpen(false);
      setCreateMenuOpen(false);
    }
    document.addEventListener('click', handleOutsideClick);
    return () => document.removeEventListener('click', handleOutsideClick);
  }, []);

  const { data: plansData } = useQuery({
    queryKey: ['companion-plans'],
    queryFn: () => apiFetch('/api/companion/plans'),
    staleTime: 5 * 60_000,
  });
  const plans = plansData?.plans || [];
  const mockTests = plansData?.mock_tests || [];

  const activePlan = useMemo(
    () => globalMode ? {plan_id:'global',title:'Global Calendar',my_role:'viewer'} : plans.find((p) => p.plan_id === planId) || null,
    [plans, planId,globalMode]
  );

  // If URL planId is missing/deleted once plans load, redirect back to Hub
  useEffect(() => {
    if (plansData && plans.length > 0 && !activePlan) {
      navigate('/companion', { replace: true });
    }
  }, [plansData, plans.length, activePlan, navigate]);

  const myRole = activePlan?.my_role || 'viewer';
  const editable = !globalMode && ['owner','admin','editor'].includes(myRole);
  const todayIso = toIsoDate(now);

  // Compute date range for Day / Week / Month
  const { visibleDays, monthCells, queryStartDate, queryEndDate, headerTitle } = useMemo(() => {
    if (viewMode === 'day') {
      const iso = toIsoDate(selectedDate);
      return {
        visibleDays: [
          {
            date: selectedDate,
            iso,
            dow: DOW_NAMES[selectedDate.getDay()],
            dom: selectedDate.getDate(),
            today: iso === todayIso,
          },
        ],
        monthCells: [],
        queryStartDate: iso,
        queryEndDate: iso,
        headerTitle: `${MON_NAMES[selectedDate.getMonth()]} ${selectedDate.getDate()}, ${selectedDate.getFullYear()}`,
      };
    }

    if (viewMode === 'month') {
      const y = selectedDate.getFullYear();
      const m = selectedDate.getMonth();
      const firstDow = new Date(y, m, 1).getDay();
      const startCell = new Date(y, m, 1 - firstDow);
      const cells = [];
      for (let i = 0; i < 42; i += 1) {
        const d = new Date(startCell.getFullYear(), startCell.getMonth(), startCell.getDate() + i);
        const iso = toIsoDate(d);
        cells.push({
          date: d,
          iso,
          dom: d.getDate(),
          other: d.getMonth() !== m,
          today: iso === todayIso,
        });
      }
      return {
        visibleDays: [],
        monthCells: cells,
        queryStartDate: cells[0].iso,
        queryEndDate: cells[cells.length - 1].iso,
        headerTitle: `${MON_NAMES[m]} ${y}`,
      };
    }

    // Week view (Sunday–Saturday like Google Calendar)
    const dow = selectedDate.getDay();
    const sun = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate() - dow);
    const weekDays = [];
    for (let i = 0; i < 7; i += 1) {
      const d = new Date(sun.getFullYear(), sun.getMonth(), sun.getDate() + i);
      const iso = toIsoDate(d);
      weekDays.push({
        date: d,
        iso,
        dow: DOW_NAMES[d.getDay()],
        dom: d.getDate(),
        today: iso === todayIso,
      });
    }
    const firstM = weekDays[0].date.getMonth();
    const lastM = weekDays[6].date.getMonth();
    const y0 = weekDays[0].date.getFullYear();
    const title =
      firstM === lastM
        ? `${MON_NAMES[firstM]} ${y0}`
        : `${MON_NAMES[firstM].slice(0, 3)} – ${MON_NAMES[lastM].slice(0, 3)} ${weekDays[6].date.getFullYear()}`;
    return {
      visibleDays: weekDays,
      monthCells: [],
      queryStartDate: weekDays[0].iso,
      queryEndDate: weekDays[6].iso,
      headerTitle: title,
    };
  }, [selectedDate, viewMode, todayIso]);

  const isSharedPlan = (activePlan?.member_count || activePlan?.members?.length || 1) > 1;
  const { data: blocksData, isLoading: blocksLoading } = useQuery({
    queryKey: ['companion-blocks', planId, queryStartDate, queryEndDate],
    queryFn: () =>
      apiFetch(
        globalMode ? `/api/companion/global?start_date=${queryStartDate}&end_date=${queryEndDate}` : `/api/companion/plans/${planId}/blocks?start_date=${queryStartDate}&end_date=${queryEndDate}`
      ),
    enabled: Boolean(planId),
    staleTime: isSharedPlan ? 15_000 : 120_000,
    refetchInterval: isSharedPlan ? 15_000 : false,
    refetchIntervalInBackground: false,
  });

  const allBlocks=blocksData?.blocks||[];
  const blocks=filterModes.length?allBlocks.filter(b=>b.segments.some(seg=>filterModes.includes(seg.mode))):allBlocks;
  const selectedBlock=allBlocks.find(b=>b.block_id===selectedBlockId);
  const todayBlocks=allBlocks.filter(b=>b.block_date===todayIso);
  const todaySegs=todayBlocks.flatMap(b=>b.segments.filter(x=>x.mode!=='break'));
  const complete=todaySegs.filter(x=>x.track?.state_code==='completed').length;
  const todayPct=todaySegs.length?Math.round(100*complete/todaySegs.length):0;
  const {data:prefs}=useQuery({queryKey:['companion-preferences'],queryFn:()=>apiFetch('/api/companion/preferences')});
  useEffect(()=>{if(prefs){setFilterModes(prefs.calendar_filters?.modes||[]);setDensity(prefs.calendar_settings?.density||52);}},[prefs]);
  async function updatePrefs(settings,filters){try{await apiFetch('/api/companion/preferences',{method:'PATCH',body:JSON.stringify({calendar_settings:settings,calendar_filters:filters})});queryClient.invalidateQueries({queryKey:['companion-preferences']});}catch(e){alert(e.message);}}
  const {data:analytics}=useQuery({queryKey:['companion-analytics',planId,queryStartDate,queryEndDate],queryFn:()=>apiFetch(`/api/companion/analytics?start_date=${queryStartDate}&end_date=${queryEndDate}${globalMode?'':'&plan_id='+planId}`),enabled:tool==='analysis'});
  const {data:backlog}=useQuery({queryKey:['companion-backlog',planId],queryFn:()=>apiFetch(`/api/companion/plans/${planId}/backlog`),enabled:!globalMode&&tool==='backlog'});
  const {data:history}=useQuery({queryKey:['companion-history',planId],queryFn:()=>apiFetch(`/api/companion/plans/${planId}/history`),enabled:!globalMode&&tool==='history'});
  async function scheduleItem(item){
    const [h,m]=backlogTime.split(':').map(Number);
    try{await apiFetch(`/api/companion/plans/${planId}/backlog/${item.backlog_id}/schedule`,{method:'POST',body:JSON.stringify({block_date:backlogDate,start_minute:h*60+m,allow_overlap:false})});invalidateCompanion(queryClient);queryClient.invalidateQueries({queryKey:['companion-backlog',planId]});}
    catch(e){alert(e.message);}
  }
  async function historyAction(id,action){try{await apiFetch(`/api/companion/plans/${planId}/history/${id}/${action}`,{method:'POST'});invalidateCompanion(queryClient);queryClient.invalidateQueries({queryKey:['companion-history',planId]});}catch(e){alert(e.message);}}

  const busyBlocks = blocksData?.busy_blocks || [];
  const planTasks = blocksData?.tasks || [];

  useEffect(() => {
    if (blocksData && typeof blocksData.notes === 'string') {
      setNotesDraft(blocksData.notes);
    }
  }, [blocksData?.notes, planId]);

  const { data: membersData, refetch: refetchMembers } = useQuery({
    queryKey: ['companion-members', planId],
    queryFn: () => apiFetch(`/api/companion/plans/${planId}/members`),
    enabled: !globalMode && Boolean(planId) && activeRailTab === 'friends',
    staleTime: 5 * 60_000,
  });

  function scrollToCurrentTime(smooth = false) {
    const el = calBodyRef.current;
    if (!el) return;
    const n = new Date();
    const nowMin = n.getHours() * 60 + n.getMinutes();
    const nowY = (nowMin / 60) * SLOT_H;
    const top = Math.max(0, nowY - el.clientHeight / 2);
    el.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
  }

  useEffect(() => {
    if (!blocksLoading && viewMode !== 'month' && !hasCenteredRef.current && calBodyRef.current) {
      hasCenteredRef.current = true;
      requestAnimationFrame(() => scrollToCurrentTime(false));
    }
  }, [blocksLoading, viewMode]);

  // Mini month calendar cells
  const miniCells = useMemo(() => {
    const y = miniMonthDate.getFullYear();
    const m = miniMonthDate.getMonth();
    const firstDow = new Date(y, m, 1).getDay();
    const startCell = new Date(y, m, 1 - firstDow);
    const selIso = toIsoDate(selectedDate);
    const cells = [];
    for (let i = 0; i < 42; i += 1) {
      const d = new Date(startCell.getFullYear(), startCell.getMonth(), startCell.getDate() + i);
      const iso = toIsoDate(d);
      cells.push({
        date: d,
        iso,
        dom: d.getDate(),
        other: d.getMonth() !== m,
        today: iso === todayIso,
        selected: iso === selIso,
      });
    }
    return cells;
  }, [miniMonthDate, todayIso, selectedDate]);

  const timeOptionsStart = useMemo(() => {
    const opts = [];
    for (let m = 0; m < 1440; m += 15) opts.push(m);
    return opts;
  }, []);

  const timeOptionsEnd = useMemo(() => {
    const opts = [];
    for (let m = 15; m <= 1440; m += 15) opts.push(m);
    return opts;
  }, []);

  function jumpToToday() {
    const n = new Date();
    const today = new Date(n.getFullYear(), n.getMonth(), n.getDate());
    setSelectedDate(today);
    setMiniMonthDate(new Date(n.getFullYear(), n.getMonth(), 1));
    if (viewMode !== 'month') {
      requestAnimationFrame(() => scrollToCurrentTime(true));
    }
  }

  function navigateDate(dir) {
    let next;
    if (viewMode === 'day') {
      next = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate() + dir);
    } else if (viewMode === 'week') {
      next = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate() + dir * 7);
    } else {
      next = new Date(selectedDate.getFullYear(), selectedDate.getMonth() + dir, 1);
    }
    setSelectedDate(next);
    setMiniMonthDate(new Date(next.getFullYear(), next.getMonth(), 1));
  }

  async function toggleOverlayPlan(targetPlanId) {
    if(globalMode){const p=plans.find(x=>x.plan_id===targetPlanId);try{await apiFetch(`/api/companion/plans/${targetPlanId}/preferences`,{method:'PATCH',body:JSON.stringify({show_in_global:!p?.show_in_global})});invalidateCompanion(queryClient);}catch(e){alert(e.message);}return;}

    if (targetPlanId === planId) return;
    setOverlayPlanIds((prev) => {
      const next = new Set(prev);
      if (next.has(targetPlanId)) next.delete(targetPlanId);
      else next.add(targetPlanId);
      return next;
    });
  }

  function toggleRailDrawer(tab) {
    if(activeRailTab===tab){setActiveRailTab(null);setLeftCollapsed(false);setRightCollapsed(true);}else openSide(tab);
  }

  function openSide(tab){setLastPanel(tab);setActiveRailTab(tab);setRightCollapsed(false);setLeftCollapsed(true);setHoverBlock(null);}
  function toggleRightRail() {
    if(activeRailTab){setLastPanel(activeRailTab);setActiveRailTab(null);setRightCollapsed(true);setLeftCollapsed(false);}
    else {openSide(lastPanel);}
  }

  async function handlePeopleInviteSubmit(e) {
    e.preventDefault();
    setPeopleMsg({ text: '', type: '' });
    if (!peopleSearch.trim()) return;
    if (myRole !== 'owner') {
      setPeopleMsg({ text: 'Only the plan owner can invite friends.', type: 'err' });
      return;
    }
    try {
      await apiFetch(`/api/companion/plans/${planId}/members`, {
        method: 'POST',
        body: JSON.stringify({ identifier: peopleSearch.trim(), role: 'editor' }),
      });
      setPeopleSearch('');
      setPeopleMsg({ text: 'Invited as Editor!', type: 'ok' });
      queryClient.invalidateQueries({ queryKey: ['companion-plans'] });
      queryClient.invalidateQueries({ queryKey: ['companion-members', planId] });
    } catch (err) {
      setPeopleMsg({ text: err.message || 'User not found.', type: 'err' });
    }
  }

  async function handleCreatePlan(e) {
    e.preventDefault();
    setPlanErr('');
    setCreatingPlan(true);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
      const res = await apiFetch('/api/companion/plans', {
        method: 'POST',
        body: JSON.stringify({
          title: newPlanTitle.trim(),
          timezone: tz,
          invite_role: newPlanInviteRole,
        }),
      });
      await queryClient.invalidateQueries({ queryKey: ['companion-plans'] });
      setNewPlanOpen(false);
      if (res.plan?.plan_id) {
        hasCenteredRef.current = false;
        navigate(`/companion/plan/${encodeURIComponent(res.plan.plan_id)}`);
      }
    } catch (err) {
      setPlanErr(err.message || 'Could not create study plan.');
    } finally {
      setCreatingPlan(false);
    }
  }

  function openNewBlockModal(dateIso,startMin,endMin) {
    if(!editable)return;
    setEditor({planId,date:dateIso,newBlock:true,start:startMin,end:endMin,key:'new-'+Date.now()});
    openSide('editor');
  }

  function openEditBlockModal(block,segmentId=null) {
    const role=block.my_role||myRole;
    if(!['owner','admin','editor'].includes(role))return;
    setEditor({planId:block.plan_id||planId,date:block.block_date,blockId:block.block_id,segmentId,key:block.block_id+'-'+(segmentId||'full')});
    openSide('editor');
  }

  function handleParentStartChange(nextStart) {
    setEvStartMin(nextStart);
    const nextEnd = evEndMin <= nextStart ? Math.min(1440, nextStart + 60) : evEndMin;
    if (nextEnd !== evEndMin) setEvEndMin(nextEnd);
    setModalSegs((prev) => {
      if (!prev.length) return prev;
      const copy = prev.map((s) => ({ ...s }));
      copy[0].start_minute = nextStart;
      if (copy[0].end_minute <= nextStart) {
        copy[0].end_minute = Math.min(nextEnd, nextStart + 15);
      }
      copy[copy.length - 1].end_minute = nextEnd;
      return copy;
    });
  }

  function handleParentEndChange(nextEnd) {
    setEvEndMin(nextEnd);
    setModalSegs((prev) => {
      if (!prev.length) return prev;
      const copy = prev.map((s) => ({ ...s }));
      copy[copy.length - 1].end_minute = nextEnd;
      if (copy[copy.length - 1].start_minute >= nextEnd) {
        copy[copy.length - 1].start_minute = Math.max(evStartMin, nextEnd - 15);
      }
      return copy;
    });
  }

  function addModalSegment() {
    const defaultMock = mockTests[0]?.mock_test_id || '';
    setModalSegs((prev) => {
      const copy = prev.map((s) => ({ ...s }));
      const last = copy[copy.length - 1];
      if (last && last.end_minute - last.start_minute >= 30) {
        const mid =
          last.start_minute + Math.round((last.end_minute - last.start_minute) / 2 / 15) * 15;
        const oldEnd = last.end_minute;
        last.end_minute = mid;
        copy.push({
          mode: 'study',
          title: '',
          mock_test_id: defaultMock,
          start_minute: mid,
          end_minute: oldEnd,
          notes: '',
          question_config: null,
        });
        return copy;
      }
      const nextEnd = Math.min(1440, evEndMin + 30);
      if (nextEnd > evEndMin) {
        setEvEndMin(nextEnd);
        copy.push({
          mode: 'study',
          title: '',
          mock_test_id: defaultMock,
          start_minute: evEndMin,
          end_minute: nextEnd,
          notes: '',
          question_config: null,
        });
      }
      return copy;
    });
  }

  function removeModalSegment(idx) {
    setModalSegs((prev) => {
      if (prev.length <= 1) return prev;
      const copy = prev.filter((_, i) => i !== idx).map((s) => ({ ...s }));
      copy[0].start_minute = evStartMin;
      for (let i = 0; i < copy.length - 1; i++) {
        copy[i + 1].start_minute = copy[i].end_minute;
      }
      copy[copy.length - 1].end_minute = evEndMin;
      return copy;
    });
  }

  function updateModalSegment(idx, patch) {
    setModalSegs((prev) => {
      const copy = prev.map((s, i) => (i === idx ? { ...s, ...patch } : { ...s }));
      if (patch.end_minute !== undefined && idx < copy.length - 1) {
        copy[idx + 1].start_minute = patch.end_minute;
      }
      if (patch.start_minute !== undefined && idx > 0) {
        copy[idx - 1].end_minute = patch.start_minute;
      }
      return copy;
    });
  }

  function buildSegmentsPayload(parentTitle) {
    const getMockName = (id) => mockTests.find((m) => m.mock_test_id === id)?.mock_name || 'Mock Test';
    return modalSegs.map((s, idx) => ({
      segment_id: s.segment_id || null,
      mode: s.mode,
      title:
        s.mode === 'mock'
          ? s.title?.trim() || getMockName(s.mock_test_id)
          : (s.title || '').trim() || (modalSegs.length > 1 ? `${parentTitle} (Part ${idx + 1})` : parentTitle),
      start_minute: s.start_minute,
      end_minute: s.end_minute,
      mock_test_id: s.mode === 'mock' ? s.mock_test_id || null : null,
      notes: s.mode === 'study' ? s.notes || '' : null,
      question_config: s.mode === 'mock' ? s.question_config || null : null,
    }));
  }

  async function submitBlock(allowOverlap = false) {
    setBlockErr('');
    setConflictPrompt(null);
    setSavingBlock(true);

    try {
      const cleanTitle = evTitle.trim() || modalSegs[0]?.title?.trim() || 'Study Block';
      const segments = buildSegmentsPayload(cleanTitle);
      for (const seg of segments) {
        if (seg.mode === 'mock' && !seg.mock_test_id && !seg.question_config) {
          throw new Error('Please select a Mock Test (or configure questions in Day Plan).');
        }
      }

      const body = JSON.stringify({
        title: cleanTitle,
        block_date: evDate,
        start_minute: evStartMin,
        end_minute: evEndMin,
        color: evColor,
        segments,
        allow_overlap: allowOverlap,
        expected_version: editingBlockId ? editingVersion : null,
      });

      const url = editingBlockId
        ? `/api/companion/blocks/${editingBlockId}`
        : `/api/companion/plans/${planId}/blocks`;
      const method = editingBlockId ? 'PUT' : 'POST';

      try {
        await apiFetch(url, { method, body });
      } catch (fetchErr) {
        if (fetchErr.status === 409) {
          setConflictPrompt(fetchErr.message || 'This time overlaps with another study plan.');
          setSavingBlock(false);
          return;
        }
        throw fetchErr;
      }

      await queryClient.invalidateQueries({ queryKey: ['companion-blocks', planId] });
      setEventModalOpen(false);
    } catch (err) {
      setBlockErr(err.message || 'Could not save study block.');
    } finally {
      setSavingBlock(false);
    }
  }

  async function handleDeleteBlock() {
    if (!editingBlockId || !editable) return;
    setSavingBlock(true);
    try {
      await apiFetch(`/api/companion/blocks/${editingBlockId}`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['companion-blocks', planId] });
      setEventModalOpen(false);
    } catch (err) {
      setBlockErr(err.message || 'Could not delete block.');
    } finally {
      setSavingBlock(false);
    }
  }

  function handleColumnMouseDown(e, dayIso) {
    if (!editable || e.button !== 0) return;
    const col = e.currentTarget;
    const rect = col.getBoundingClientRect();
    const startY = e.clientY;
    const snapMin = (clientY) => {
      const raw = ((clientY - rect.top) / SLOT_H) * 60;
      return Math.max(0, Math.min(1440, Math.round(raw / 15) * 15));
    };
    const initialStart = Math.min(1425, snapMin(startY));
    let moved = false;
    let curStart = initialStart;
    let curEnd = Math.min(1440, initialStart + 60);

    setDragPreview({ dayIso, startMin: curStart, endMin: curEnd });

    function onMove(mv) {
      if (Math.abs(mv.clientY - startY) < 6) return;
      moved = true;
      const t = snapMin(mv.clientY);
      curStart = Math.min(initialStart, t);
      curEnd = Math.max(curStart + 15, Math.max(initialStart, t));
      setDragPreview({ dayIso, startMin: curStart, endMin: curEnd });
    }

    function onUp() {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      setDragPreview(null);
      if (!moved) {
        openNewBlockModal(dayIso, initialStart, Math.min(1440, initialStart + 60));
      } else {
        openNewBlockModal(dayIso, curStart, curEnd);
      }
    }

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  function handleSegmentClick(e,block,seg) {
    e.stopPropagation();
    const target=seg||block.segments.find(s=>s.mode==='mock')||block.segments.find(s=>s.mode==='study')||block.segments[0];
    setSelectedBlockId(block.block_id);setSelectedSegment(target?.segment_id||null);openSide('activity');
  }

  async function handleLaunchMock() {
    if (!mockModal?.seg?.segment_id) return;
    setLaunchingMock(true);
    try {
      const res = await apiFetch(`/api/companion/segments/${mockModal.seg.segment_id}/start-mock`, {
        method: 'POST',
      });
      navigate(`/tests/${res.test_id}`);
    } catch (err) {
      setMockModal((prev) => (prev ? { ...prev, err: err.message || 'Cannot start Mock Test.' } : null));
    } finally {
      setLaunchingMock(false);
    }
  }

  async function handleSaveNotes() {
    if (!editable) return;
    setNotesSavedMsg('Saving...');
    try {
      await apiFetch(`/api/companion/plans/${planId}/notes`, {
        method: 'PUT',
        body: JSON.stringify({ notes: notesDraft }),
      });
      queryClient.setQueryData(['companion-blocks', planId, queryStartDate, queryEndDate], (old) =>
        old ? { ...old, notes: notesDraft } : old
      );
      setNotesSavedMsg('Saved');
      setTimeout(() => setNotesSavedMsg(''), 1500);
    } catch (err) {
      setNotesSavedMsg(err.message || 'Failed');
    }
  }

  async function handleAddTask(e) {
    e.preventDefault();
    if (!editable || !newTaskText.trim()) return;
    try {
      await apiFetch(`/api/companion/plans/${planId}/tasks`, {
        method: 'POST',
        body: JSON.stringify({ text: newTaskText.trim() }),
      });
      setNewTaskText('');
      queryClient.invalidateQueries({ queryKey: ['companion-blocks', planId] });
    } catch (_) {}
  }

  async function handleToggleTask(task) {
    if (!editable) return;
    try {
      await apiFetch(`/api/companion/tasks/${task.task_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_done: !task.is_done }),
      });
      queryClient.invalidateQueries({ queryKey: ['companion-blocks', planId] });
    } catch (_) {}
  }

  async function handleDeleteTask(taskId) {
    if (!editable) return;
    try {
      await apiFetch(`/api/companion/tasks/${taskId}`, { method: 'DELETE' });
      queryClient.invalidateQueries({ queryKey: ['companion-blocks', planId] });
    } catch (_) {}
  }

  async function handleInviteMember(e) {
    e.preventDefault();
    setShareMsg({ text: '', type: '' });
    if (!inviteIdent.trim()) return;
    try {
      await apiFetch(`/api/companion/plans/${planId}/members`, {
        method: 'POST',
        body: JSON.stringify({ identifier: inviteIdent.trim(), role: inviteRole }),
      });
      setInviteIdent('');
      setShareMsg({ text: 'Collaborator added!', type: 'ok' });
      refetchMembers();
      queryClient.invalidateQueries({ queryKey: ['companion-plans'] });
    } catch (err) {
      setShareMsg({ text: err.message || 'Could not invite user.', type: 'err' });
    }
  }

  async function handleMemberRoleChange(memberUserId, nextVal) {
    setShareMsg({ text: '', type: '' });
    try {
      if (nextVal === 'remove') {
        await apiFetch(`/api/companion/plans/${planId}/members/${memberUserId}`, { method: 'DELETE' });
      } else {
        await apiFetch(`/api/companion/plans/${planId}/members/${memberUserId}`, {
          method: 'PATCH',
          body: JSON.stringify({ role: nextVal }),
        });
      }
      refetchMembers();
      queryClient.invalidateQueries({ queryKey: ['companion-plans'] });
    } catch (err) {
      setShareMsg({ text: err.message || 'Could not update collaborator.', type: 'err' });
    }
  }

  async function handleInviteLinkRoleChange(nextRole) {
    try {
      await apiFetch(`/api/companion/plans/${planId}`, {
        method: 'PATCH',
        body: JSON.stringify({ invite_role: nextRole }),
      });
      refetchMembers();
      queryClient.invalidateQueries({ queryKey: ['companion-plans'] });
    } catch (_) {}
  }

  function copyInviteUrl() {
    const code = membersData?.invite_code || activePlan?.invite_code;
    if (!code) return;
    const url = `${window.location.origin}/companion/join/${code}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  }

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const nowTopPx = (nowMin / 60) * SLOT_H;
  const hasTodayVisible = visibleDays.some((d) => d.today);

  const myPlans = plans.filter((p) => p.my_role === 'owner');
  const sharedPlans = plans.filter((p) => p.my_role !== 'owner');

  const blocksByDate = useMemo(() => {
    const m = new Map();
    blocks.forEach((b) => {
      if (!m.has(b.block_date)) m.set(b.block_date, []);
      m.get(b.block_date).push(b);
    });
    return m;
  }, [blocks]);

  const overlayByDate = useMemo(() => {
    const m = new Map();
    busyBlocks.forEach((b) => {
      if (!overlayPlanIds.has(b.plan_id)) return;
      if (!m.has(b.block_date)) m.set(b.block_date, []);
      m.get(b.block_date).push(b);
    });
    return m;
  }, [busyBlocks, overlayPlanIds]);

  return (
    <div className="comp-theme-scope gcal-shell" style={{"--cp-slot":SLOT_H+"px"}}>
      {/* Top Bar */}
      <header className="gcal-topbar">
        <div className="gcal-top-left">
          <div className={`gcal-brand-group${leftCollapsed ? ' compact' : ''}`}>
            <button
              type="button"
              className="gcal-icon-circle"
              onClick={() => setLeftCollapsed((c) => !c)}
              title="Toggle sidebar"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z" />
              </svg>
            </button>

            <button
              type="button"
              className="gcal-home-btn"
              onClick={() => navigate('/')}
              title="Go to Test Portal Home"
            >
              <span className="gcal-home-badge">&#8962;</span>
              <span>Home</span>
            </button>

            <button
              type="button"
              className="gcal-pill-btn gcal-plans-pill"
              onClick={() => navigate('/companion')}
              title="Back to Companion Plans Hub"
            >
              Plans
            </button>
          </div>

          <button type="button" className="gcal-pill-btn" onClick={jumpToToday}>
            Today
          </button>
          <button
            type="button"
            className="gcal-icon-circle gcal-chevron-btn"
            onClick={() => navigateDate(-1)}
            title="Previous"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z" />
            </svg>
          </button>
          <button
            type="button"
            className="gcal-icon-circle gcal-chevron-btn"
            onClick={() => navigateDate(1)}
            title="Next"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z" />
            </svg>
          </button>
          <span className="gcal-date-label">{headerTitle}</span>
          {activePlan && (
            <span className="gcal-plan-chip" title={activePlan.title}>
              {activePlan.title}
            </span>
          )}
        </div>

        <div className={`gcal-top-right${rightCollapsed ? ' rail-collapsed' : ''}`}>
          <button
            type="button"
            className="gcal-icon-circle"
            title="Search / invite people"
            onClick={() => {
              setLeftCollapsed(false);
              setTimeout(() => peopleInputRef.current?.focus(), 50);
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z" />
            </svg>
          </button>

          <button
            type="button"
            className="gcal-icon-circle"
            title="Collaborators & Share settings"
            onClick={() => toggleRailDrawer('friends')}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19.14 12.94c.04-.31.06-.63.06-.94 0-.31-.02-.63-.06-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z" />
            </svg>
          </button>

          <div className="cp-toolbar">
            {[['settings','⚙','Calendar Settings'],['filters','≡','Calendar Filters'],['analysis','▥','Analysis'],...(!globalMode?[['history','↶','Undo / Redo'],['backlog','☷','Unscheduled']]:[])].map(([id,icon,label])=><button className="gcal-icon-circle" title={label} aria-label={label} key={id} onClick={e=>{e.stopPropagation();setTool(tool===id?null:id);}}>{icon}</button>)}
            {tool&&<div className="cp-toolbar-popup" onClick={e=>e.stopPropagation()}>
              <header><strong>{{settings:'Calendar Settings',filters:'Calendar Filters',analysis:'Analysis',history:'Undo / Redo',backlog:'Unscheduled'}[tool]}</strong><button onClick={()=>setTool(null)}>×</button></header>
              {tool==='settings'&&<><label>Calendar density <select value={density} onChange={e=>setDensity(+e.target.value)}><option value={40}>Compact</option><option value={52}>Standard</option><option value={68}>Comfortable</option></select></label><div className="cp-actions"><button onClick={()=>setDensity(52)}>Reset</button><button onClick={()=>{updatePrefs({density},null);setTool(null);}}>Apply</button></div></>}
              {tool==='filters'&&<>{Object.keys(MODE_ICON).map(mode=><label key={mode}><input type="checkbox" checked={filterModes.includes(mode)} onChange={()=>setFilterModes(prev=>prev.includes(mode)?prev.filter(x=>x!==mode):[...prev,mode])}/>{mode}</label>)}<div className="cp-actions"><button onClick={()=>setFilterModes([])}>Reset</button><button onClick={()=>{updatePrefs(null,{modes:filterModes});setTool(null);}}>Apply</button></div></>}
              {tool==='analysis'&&<><div className="cp-analytics-compact">{[['Planned',analytics?.summary?.planned+' min'],['Actual',analytics?.summary?.actual+' min'],['Completed',analytics?.summary?.complete],['Partial',analytics?.summary?.partial],['Skipped',analytics?.summary?.skipped],['Mocks',analytics?.summary?.mocks]].map(([k,v])=><div key={k}><small>{k}</small><strong>{analytics?v:'—'}</strong></div>)}</div><button className='cp-primary' onClick={()=>navigate('/companion/analytics?start='+queryStartDate+'&end='+queryEndDate+(globalMode?'':'&plan='+planId))}>Open Analysis</button></>}
              {tool==='history'&&<div className="cp-history-list">{(history?.changes||history?.history||[]).map(h=><div key={h.change_id}><span>{h.operation}</span><button onClick={()=>historyAction(h.change_id,'undo')}>Undo</button><button onClick={()=>historyAction(h.change_id,'redo')}>Redo</button></div>)}</div>}
              {tool==='backlog'&&<div><label>New date <input type='date' value={backlogDate} onChange={e=>setBacklogDate(e.target.value)}/></label><label>Time <input type='time' value={backlogTime} onChange={e=>setBacklogTime(e.target.value)}/></label>{(backlog?.items||[]).filter(b=>b.backlog_status==='pending').map(b=><div className='cp-backlog-row' key={b.backlog_id}><span>{b.title} · {b.duration_minutes}m</span><button onClick={()=>scheduleItem(b)}>Schedule</button></div>)}{!(backlog?.items||[]).some(b=>b.backlog_status==='pending')&&<small>No unscheduled activities</small>}</div>}
            </div>}
          </div>
          {/* Week v Dropdown */}
          <div className="gcal-view-dropdown-wrap">
            <button
              type="button"
              className="gcal-view-pill"
              onClick={(e) => {
                e.stopPropagation();
                setCreateMenuOpen(false);
                setViewMenuOpen((o) => !o);
              }}
            >
              <span>{viewMode.charAt(0).toUpperCase() + viewMode.slice(1)}</span>
              <span style={{ fontSize: 10 }}>&#9662;</span>
            </button>

            {viewMenuOpen && (
              <div className="gcal-dropdown-menu" onClick={(e) => e.stopPropagation()}>
                {['day', 'week', 'month'].map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`gcal-dropdown-item${viewMode === v ? ' active' : ''}`}
                    onClick={() => {
                      setViewMode(v);
                      setViewMenuOpen(false);
                      if (v !== 'month') {
                        requestAnimationFrame(() => scrollToCurrentTime(false));
                      }
                    }}
                  >
                    <span>{v.charAt(0).toUpperCase() + v.slice(1)}</span>
                    <span>{v.charAt(0).toUpperCase()}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="gcal-body">
        {/* Left Panel (Google Calendar style, collapsible) */}
        <aside className={`gcal-left${leftCollapsed ? ' collapsed' : ''}`}>
          <div className="gcal-create-wrap">
            <button
              type="button"
              className="gcal-create-btn"
              onClick={(e) => {
                e.stopPropagation();
                setViewMenuOpen(false);
                setCreateMenuOpen((o) => !o);
              }}
            >
              <span style={{ fontSize: 20, fontWeight: 400 }}>+</span>
              <span>Create</span>
              <span style={{ fontSize: 10, marginLeft: 4 }}>&#9662;</span>
            </button>

            {createMenuOpen && (
              <div
                className="gcal-dropdown-menu"
                style={{ left: 0, right: 'auto', minWidth: 195 }}
                onClick={(e) => e.stopPropagation()}
              >
                {editable && (
                  <button
                    type="button"
                    className="gcal-dropdown-item"
                    onClick={() => {
                      setCreateMenuOpen(false);
                      const startM = Math.min(1380, now.getHours() * 60);
                      openNewBlockModal(toIsoDate(selectedDate), startM, startM + 60);
                    }}
                  >
                    <span>&#128197; Study Block</span>
                  </button>
                )}
                <button
                  type="button"
                  className="gcal-dropdown-item"
                  onClick={() => {
                    setCreateMenuOpen(false);
                    setNewPlanTitle('');
                    setNewPlanInviteRole('viewer');
                    setPlanErr('');
                    setNewPlanOpen(true);
                  }}
                >
                  <span>&#128101; New Companion Plan</span>
                </button>
              </div>
            )}
          </div>

          {/* Mini Month Calendar */}
          <div className="gcal-mini-cal">
            <div className="gcal-mini-head">
              <span className="gcal-mini-title">
                {MON_NAMES[miniMonthDate.getMonth()]} {miniMonthDate.getFullYear()}
              </span>
              <div>
                <button
                  type="button"
                  className="gcal-mini-nav"
                  onClick={() =>
                    setMiniMonthDate(
                      (m) => new Date(m.getFullYear(), m.getMonth() - 1, 1)
                    )
                  }
                >
                  &#8249;
                </button>
                <button
                  type="button"
                  className="gcal-mini-nav"
                  onClick={() =>
                    setMiniMonthDate(
                      (m) => new Date(m.getFullYear(), m.getMonth() + 1, 1)
                    )
                  }
                >
                  &#8250;
                </button>
              </div>
            </div>

            <div className="gcal-mini-grid">
              {DOW_SHORT.map((d, i) => (
                <div key={i} className="gcal-mini-dow">
                  {d}
                </div>
              ))}
              {miniCells.map((c) => (
                <button
                  key={c.iso}
                  type="button"
                  className={`gcal-mini-day${c.other ? ' other' : ''}${c.today ? ' today' : ''}${
                    c.selected ? ' selected' : ''
                  }`}
                  onClick={() => {
                    setSelectedDate(c.date);
                    setMiniMonthDate(new Date(c.date.getFullYear(), c.date.getMonth(), 1));
                  }}
                >
                  {c.dom}
                </button>
              ))}
            </div>
          </div>

          {/* Search for people */}
          <form onSubmit={handlePeopleInviteSubmit} style={globalMode?{display:"none"}:undefined}>
            <div className="gcal-people-search">
              <span style={{ fontSize: 14, color: 'var(--c-muted)' }}>&#128101;</span>
              <input
                ref={peopleInputRef}
                type="text"
                placeholder="Invite @username or email"
                value={peopleSearch}
                onChange={(e) => setPeopleSearch(e.target.value)}
              />
            </div>
            {peopleMsg.text && (
              <div
                style={{
                  fontSize: 11.5,
                  marginTop: 5,
                  color: peopleMsg.type === 'ok' ? 'var(--c-accent-text)' : 'var(--c-rose)',
                }}
              >
                {peopleMsg.text}
              </div>
            )}
          </form>

          <div className="cp-calendar-progress"><div><strong>Today's Progress</strong><b>{todayPct}%</b></div><div className="cp-progress-line"><i style={{width:todayPct+'%'}}/></div><small>{complete} of {todaySegs.length} activities complete</small></div>
          {/* My Plans checkboxes */}
          <div className="gcal-list-group">
            <div className="gcal-group-head">
              <span>My plans</span>
              <span>&#9652;</span>
            </div>
            {myPlans.map((p) => {
              const isActive = p.plan_id === planId;
              const checked = globalMode ? p.show_in_global!==false : isActive || overlayPlanIds.has(p.plan_id);
              return (
                <label key={p.plan_id} className="gcal-check-row">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={isActive}
                    onChange={() => toggleOverlayPlan(p.plan_id)}
                  />
                  <span
                    style={{
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      fontWeight: isActive ? 700 : 400,
                    }}
                    title={isActive ? `${p.title} (Active)` : `Overlay ${p.title}`}
                  >
                    {p.title}
                  </span>
                </label>
              );
            })}
          </div>

          {/* Shared Plans checkboxes */}
          {sharedPlans.length > 0 && (
            <div className="gcal-list-group">
              <div className="gcal-group-head">
                <span>Shared plans</span>
                <span>&#9652;</span>
              </div>
              {sharedPlans.map((p) => {
                const isActive = p.plan_id === planId;
                const checked = globalMode ? p.show_in_global!==false : isActive || overlayPlanIds.has(p.plan_id);
                return (
                  <label key={p.plan_id} className="gcal-check-row">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isActive}
                      onChange={() => toggleOverlayPlan(p.plan_id)}
                    />
                    <span
                      style={{
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        fontWeight: isActive ? 700 : 400,
                      }}
                    >
                      {p.title}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </aside>

        {/* Center Calendar Surface */}
        <section className={`gcal-center${rightCollapsed ? ' rail-collapsed' : ''}`}>
          <div ref={calBodyRef} className="gcal-cal-body">
            {viewMode === 'month' ? (
              <>
                <div className="gcal-month-dow-row">
                  {DOW_NAMES.map((d) => (
                    <div key={d} className="gcal-month-dow-cell">
                      {d}
                    </div>
                  ))}
                </div>
                <div className="gcal-month-grid">
                  {monthCells.map((cell) => {
                    const cellBlocks = blocksByDate.get(cell.iso) || [];
                    return (
                      <div
                        key={cell.iso}
                        className={`gcal-month-cell${cell.other ? ' other' : ''}`}
                        onClick={() => {
                          setSelectedDate(cell.date);
                          setMiniMonthDate(new Date(cell.date.getFullYear(), cell.date.getMonth(), 1));
                          setViewMode('day');
                          requestAnimationFrame(() => scrollToCurrentTime(false));
                        }}
                      >
                        <span className={`gcal-month-num${cell.today ? ' today' : ''}`}>{cell.dom}</span>
                        {cellBlocks.map((b) =>
                          (b.segments || []).map((seg) => (
                            <div
                              key={seg.segment_id || seg.position}
                              className={`gcal-month-chip${seg.mode === 'mock' ? ' mock' : ''}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSegmentClick(e, b, seg);
                              }}
                            >
                              {fmtMinute(seg.start_minute)} {seg.title}
                            </div>
                          ))
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <>
                <div className={`gcal-header-row ${viewMode}`}>
                  <div className="gcal-gutter-head">IST</div>
                  {visibleDays.map((d) => (
                    <div
                      key={d.iso}
                      className={`gcal-day-head${d.today ? ' today' : ''}`}
                      onClick={() => {
                        setSelectedDate(d.date);
                        setMiniMonthDate(new Date(d.date.getFullYear(), d.date.getMonth(), 1));
                      }}
                    >
                      <div className="dow">{d.dow}</div>
                      <div className="dom">{d.dom}</div>
                    </div>
                  ))}
                </div>

                <div className={`gcal-grid-wrap ${viewMode}`}>
                  <div className="gcal-time-gutter">
                    {Array.from({ length: 24 }, (_, h) =>
                      h === 0 ? (
                        <div key={h} className="gcal-time-label" />
                      ) : (
                        <div key={h} className="gcal-time-label with-tick">
                          <span>{fmtMinute(h * 60)}</span>
                        </div>
                      )
                    )}
                    {hasTodayVisible && (
                      <div className="gcal-now-badge" style={{ top: nowTopPx }}>
                        {fmtShortNow(now)}
                      </div>
                    )}
                  </div>

                  {visibleDays.map((d) => {
                    const dayBlocks = blocksByDate.get(d.iso) || [];
                    const laneMap=layoutLanes(dayBlocks);
                    const dayOverlay = overlayByDate.get(d.iso) || [];
                    const showPreview = dragPreview && dragPreview.dayIso === d.iso;

                    return (
                      <div
                        key={d.iso}
                        className={`gcal-day-col${d.today ? ' today-col' : ''}`}
                        onMouseDown={(e) => handleColumnMouseDown(e, d.iso)}
                      >
                        {Array.from({ length: 24 }, (_, h) => (
                          <div key={h} className={`gcal-hour-slot${editable ? '' : ' readonly'}`} />
                        ))}

                        {dayOverlay.map((ov) => {
                          const top = (ov.start_minute / 60) * SLOT_H + 2;
                          const height = Math.max(((ov.end_minute - ov.start_minute) / 60) * SLOT_H - 4, 22);
                          return (
                            <div
                              key={ov.block_id}
                              className="gcal-busy-block"
                              style={{ top, height }}
                              title={`${ov.plan_title}: ${ov.title}`}
                            >
                              {ov.plan_title}: {ov.title}
                            </div>
                          );
                        })}

                        {showPreview && (
                          <div
                            className="gcal-drag-preview"
                            style={{
                              top: (dragPreview.startMin / 60) * SLOT_H + 1,
                              height: Math.max(((dragPreview.endMin - dragPreview.startMin) / 60) * SLOT_H - 2, 20),
                            }}
                          >
                            {fmtMinute(dragPreview.startMin)} – {fmtMinute(dragPreview.endMin)}
                          </div>
                        )}

                        {dayBlocks.map((block) => {
                          const top = (block.start_minute / 60) * SLOT_H + 2;
                          const totalDur = Math.max(15, block.end_minute - block.start_minute);
                          const height = Math.max((totalDur / 60) * SLOT_H - 4, 26);
                          const {lane,lanes}=laneMap.get(block.block_id)||{lane:0,lanes:1};
                          const expanded=hoverBlock===block.block_id&&!activeRailTab;
                          const fullHeight=Math.max(height,40+(block.segments?.length||1)*29);
                          const next=dayBlocks.find(other=>other.start_minute>=block.end_minute);
                          const growTop=next&&next.start_minute* SLOT_H/60 < top+fullHeight?Math.max(0,top-(fullHeight-height)):top;
                          const segs =
                            block.segments && block.segments.length > 0
                              ? block.segments
                              : [
                                  {
                                    segment_id: block.block_id,
                                    mode: 'study',
                                    title: block.title,
                                    start_minute: block.start_minute,
                                    end_minute: block.end_minute,
                                  },
                                ];

                          return (
                            <div
                              key={block.block_id}
                              className={`gcal-event-block color-${block.color || 'green'} ${expanded?'cp-expanded':''}`}
                              style={{ top:expanded?growTop:top, height:expanded?fullHeight:height,left:'calc('+(100*lane/lanes)+'% + 3px)',right:'calc('+(100*(lanes-lane-1)/lanes)+'% + 3px)'}}
                              onClick={e=>handleSegmentClick(e,block,null)}
                              onMouseEnter={()=>{if(!activeRailTab&&fullHeight>height)setHoverBlock(block.block_id);}}
                              onMouseLeave={()=>setHoverBlock(null)}
                              onMouseDown={(e) => e.stopPropagation()}
                            >
                              <div className="gcal-event-head">
                                <div className="gcal-event-head-row">
                                  <span className="gcal-event-title">{block.title}</span>
                                  {(editable||globalMode&&block.my_role!=='viewer') && (
                                    <button
                                      type="button"
                                      className="gcal-event-edit-btn"
                                      title="Edit Study Block"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openEditBlockModal(block);
                                      }}
                                    >
                                      &#9998; Edit
                                    </button>
                                  )}
                                </div>
                                <span className="gcal-event-time">
                                  {fmtMinute(block.start_minute)} – {fmtMinute(block.end_minute)}
                                </span>
                              </div>

                              <div className="gcal-seg-list">
                                {segs.map((seg) => {
                                  const segDur = Math.max(15, seg.end_minute - seg.start_minute);
                                  const isMock = seg.mode === 'mock';
                                  return (
                                    <div
                                      key={seg.segment_id || seg.position}
                                      className={`gcal-seg-chip mode-${seg.mode}${isMock ? ' mock' : ''}`}
                                      style={{ flex: `${segDur} 1 0%` }}
                                      onClick={(e) => handleSegmentClick(e, block, seg)}
                                      title={`${seg.title || block.title} (${fmtMinute(seg.start_minute)} – ${fmtMinute(
                                        seg.end_minute
                                      )})`}
                                    >
                                      <div className="gcal-seg-chip-title">
                                        {MODE_ICON[seg.mode]||'◈'}
                                        {seg.title || block.title}
                                      </div>
                                      <span className="gcal-seg-chip-time">
                                        {fmtMinute(seg.start_minute)} – {fmtMinute(seg.end_minute)}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}

                        {d.today && (
                          <div className="gcal-now-line" style={{ top: nowTopPx }}>
                            <div className="gcal-now-dot" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </section>

        {/* Right Slide-Out Tool Drawer */}
        <aside className={`gcal-rail-drawer${activeRailTab ? ' open' : ''}`}>
          <div className="gcal-rail-drawer-inner">
            {editor&&<div style={{display:activeRailTab==='editor'?'flex':'none',flexDirection:'column',minHeight:0,flex:1}}><CompanionDayEditorPage key={editor.key} embedded={editor}/></div>}
            {activeRailTab==='activity'&&selectedBlock&&<><div className="gcal-rail-drawer-head"><strong>Activity Details</strong>{['owner','admin','editor'].includes(selectedBlock.my_role||myRole)&&<button className="gcal-pill-btn" onClick={()=>openEditBlockModal(selectedBlock)}>Edit</button>}</div><CompanionDayStrip key={selectedBlockId+':'+selectedSegment} blocks={[selectedBlock]} initialSegment={selectedSegment} role={myRole} now={now} onEdit={['owner','admin','editor'].includes(selectedBlock.my_role||myRole)?openEditBlockModal:null}/></>}
            {activeRailTab === 'notes' && (
              <>
                <div className="gcal-rail-drawer-head">
                  <span>&#128161; Study Notes</span>
                  <button
                    type="button"
                    className="gcal-icon-circle"
                    style={{ width: 28, height: 28, fontSize: 16 }}
                    onClick={() => setActiveRailTab(null)}
                  >
                    &times;
                  </button>
                </div>
                <div style={{ fontSize: 12, color: 'var(--c-muted)' }}>
                  Shared notes for <strong>{activePlan?.title}</strong>
                </div>
                <textarea
                  className="gcal-note-box"
                  disabled={!editable}
                  placeholder="Write shared study goals, topics to cover, or reminders..."
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                />
                {editable && (
                  <button type="button" className="comp-btn-primary" style={{ flex: 'none' }} onClick={handleSaveNotes}>
                    {notesSavedMsg || 'Save Notes'}
                  </button>
                )}
              </>
            )}

            {activeRailTab === 'tasks' && (
              <>
                <div className="gcal-rail-drawer-head">
                  <span>&#9745; Daily Tasks</span>
                  <button
                    type="button"
                    className="gcal-icon-circle"
                    style={{ width: 28, height: 28, fontSize: 16 }}
                    onClick={() => setActiveRailTab(null)}
                  >
                    &times;
                  </button>
                </div>

                {editable && (
                  <form onSubmit={handleAddTask} style={{ display: 'flex', gap: 6 }}>
                    <input
                      type="text"
                      placeholder="Add study task..."
                      value={newTaskText}
                      onChange={(e) => setNewTaskText(e.target.value)}
                      style={{
                        flex: 1,
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: '1px solid var(--c-border-strong)',
                        background: 'var(--c-surface-2)',
                        color: 'var(--c-text)',
                        fontSize: 13,
                        outline: 'none',
                      }}
                    />
                    <button type="submit" className="comp-btn-primary" style={{ flex: 'none', padding: '0 12px' }}>
                      +
                    </button>
                  </form>
                )}

                {planTasks.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: 'var(--c-muted)' }}>No tasks added yet.</div>
                ) : (
                  planTasks.map((t) => (
                    <div key={t.task_id} className="gcal-task-row">
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={t.is_done}
                          disabled={!editable}
                          onChange={() => handleToggleTask(t)}
                        />
                        <span style={{ textDecoration: t.is_done ? 'line-through' : 'none', opacity: t.is_done ? 0.6 : 1 }}>
                          {t.text}
                        </span>
                      </label>
                      {editable && (
                        <button
                          type="button"
                          className="comp-tile-icon-btn danger"
                          onClick={() => handleDeleteTask(t.task_id)}
                          title="Delete task"
                        >
                          &times;
                        </button>
                      )}
                    </div>
                  ))
                )}
              </>
            )}

            {activeRailTab === 'friends' && (
              <>
                <div className="gcal-rail-drawer-head">
                  <span>&#128100; Collaborators</span>
                  <button
                    type="button"
                    className="gcal-icon-circle"
                    style={{ width: 28, height: 28, fontSize: 16 }}
                    onClick={() => setActiveRailTab(null)}
                  >
                    &times;
                  </button>
                </div>

                {shareMsg.text && <div className={`comp-alert ${shareMsg.type}`}>{shareMsg.text}</div>}

                {myRole === 'owner' && (
                  <form className="comp-field" onSubmit={handleInviteMember}>
                    <label>Invite friend</label>
                    <input
                      type="text"
                      placeholder="@username or email"
                      value={inviteIdent}
                      onChange={(e) => setInviteIdent(e.target.value)}
                      style={{ marginBottom: 8 }}
                    />
                    <div style={{ display: 'flex', gap: 8 }}>
                      <select
                        value={inviteRole}
                        onChange={(e) => setInviteRole(e.target.value)}
                        style={{ flex: 1 }}
                      >
                        <option value="editor">Can Edit</option>
                        <option value="viewer">View Only</option>
                      </select>
                      <button type="submit" className="comp-btn-primary" style={{ flex: 'none', padding: '0 14px' }}>
                        Invite
                      </button>
                    </div>
                  </form>
                )}

                <div>
                  {(membersData?.members || activePlan?.members || []).map((m) => (
                    <div key={m.user_id} className="comp-collab-row">
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13 }}>{m.name || m.username}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--c-muted)' }}>@{m.username}</div>
                      </div>
                      {m.role === 'owner' || myRole !== 'owner' ? (
                        <span className={`comp-role-badge ${m.role === 'owner' ? '' : m.role}`}>
                          {m.role === 'owner' ? 'Owner' : m.role === 'editor' ? 'Can Edit' : 'View Only'}
                        </span>
                      ) : (
                        <select
                          className="comp-collab-select"
                          value={m.role}
                          onChange={(e) => handleMemberRoleChange(m.user_id, e.target.value)}
                        >
                          <option value="editor">Can Edit</option>
                          <option value="viewer">View Only</option>
                          <option value="remove">Remove</option>
                        </select>
                      )}
                    </div>
                  ))}
                </div>

                {myRole === 'owner' && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      paddingTop: 10,
                      borderTop: '1px solid var(--c-border)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>Invite link joins as:</span>
                      <select
                        className="comp-collab-select"
                        value={membersData?.invite_role || activePlan?.invite_role || 'viewer'}
                        onChange={(e) => handleInviteLinkRoleChange(e.target.value)}
                      >
                        <option value="viewer">View Only</option>
                        <option value="editor">Can Edit</option>
                      </select>
                    </div>
                    <button type="button" className="gcal-pill-btn" style={{ justifyContent: 'center' }} onClick={copyInviteUrl}>
                      {copiedLink ? 'Copied Invite Link!' : 'Copy Invite Link'}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </aside>

        {/* Right Quick-Rail */}
        {(activeRailTab||editor||selectedBlock)&&<button className={`cp-edge-tab ${activeRailTab?"cp-edge-open":""}`} title={activeRailTab?"Collapse panel":"Restore panel"} onClick={toggleRightRail}>{activeRailTab?"›":"‹"}</button>}
        <aside className={`gcal-right-rail${rightCollapsed ? ' collapsed' : ''}`}>
          <button
            type="button"
            className={`gcal-rail-btn gcal-rail-tool${activeRailTab === 'notes' ? ' active' : ''}`}
            title="Study Notes"
            onClick={() => toggleRailDrawer('notes')}
          >
            &#128161;
          </button>
          <button
            type="button"
            className={`gcal-rail-btn gcal-rail-tool${activeRailTab === 'tasks' ? ' active' : ''}`}
            title="Daily Tasks"
            onClick={() => toggleRailDrawer('tasks')}
          >
            &#9745;
          </button>
          <button
            type="button"
            className={`gcal-rail-btn gcal-rail-tool${activeRailTab === 'friends' ? ' active' : ''}`}
            title="Collaborators & Permissions"
            onClick={() => toggleRailDrawer('friends')}
          >
            &#128100;
          </button>
          <div className="gcal-rail-divider" />
          {editable && (
            <button
              type="button"
              className="gcal-rail-btn gcal-rail-tool"
              title="Add Study Block"
              onClick={() => {
                const startM = Math.min(1380, now.getHours() * 60);
                openNewBlockModal(toIsoDate(selectedDate), startM, startM + 60);
              }}
            >
              +
            </button>
          )}
          <div style={{ flex: 1 }} />
          <button
            type="button"
            className="gcal-rail-btn gcal-rail-collapse-tab"
            title={rightCollapsed ? undefined : 'Hide side panel'}
            onClick={toggleRightRail}
          >
            <span>{rightCollapsed ? '‹' : '›'}</span>
            {rightCollapsed && <span className="gcal-rail-collapse-tip">Show side panel</span>}
          </button>
        </aside>
      </div>

      {/* Create New Plan Modal */}
      {newPlanOpen && (
        <div className="comp-modal-backdrop" onClick={() => setNewPlanOpen(false)}>
          <div className="comp-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="comp-modal-head">
              <div className="comp-modal-title">Create New Study Plan</div>
              <button type="button" className="comp-close-x" onClick={() => setNewPlanOpen(false)}>
                &times;
              </button>
            </div>
            <form onSubmit={handleCreatePlan}>
              {planErr && <div className="comp-alert err">{planErr}</div>}
              <div className="comp-field">
                <label htmlFor="cal-new-plan-title">Plan Title</label>
                <input
                  id="cal-new-plan-title"
                  type="text"
                  required
                  placeholder="e.g. Weekend Mock Sprint with Rahul"
                  value={newPlanTitle}
                  onChange={(e) => setNewPlanTitle(e.target.value)}
                />
              </div>
              <div className="comp-field">
                <label htmlFor="cal-new-plan-role">Default Invite Link Permission</label>
                <select
                  id="cal-new-plan-role"
                  value={newPlanInviteRole}
                  onChange={(e) => setNewPlanInviteRole(e.target.value)}
                >
                  <option value="viewer">View Only</option>
                  <option value="editor">Can Edit</option>
                </select>
              </div>
              <div className="comp-modal-actions">
                <button type="submit" className="comp-btn-primary" disabled={creatingPlan}>
                  {creatingPlan ? 'Creating...' : 'Create Study Plan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Study Block Modal (Max 2 Split Sub-Activities) */}
      {eventModalOpen && (
        <div className="comp-modal-backdrop" onClick={() => setEventModalOpen(false)}>
          <div className="comp-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="comp-modal-head">
              <div className="comp-modal-title">
                {!editable ? 'Study Block Details' : editingBlockId ? 'Edit Study Block' : 'Add Study Block'}
              </div>
              <button type="button" className="comp-close-x" onClick={() => setEventModalOpen(false)}>
                &times;
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (editable) submitBlock(false);
              }}
            >
              {blockErr && <div className="comp-alert err">{blockErr}</div>}
              {conflictPrompt && (
                <div className="comp-alert warn">
                  <div style={{ fontWeight: 700, marginBottom: 6 }}>Schedule Conflict Detected</div>
                  <div>{conflictPrompt}</div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <button type="button" className="gcal-pill-btn" onClick={() => setConflictPrompt(null)}>
                      Choose Another Time
                    </button>
                    <button
                      type="button"
                      className="comp-btn-primary"
                      onClick={() => submitBlock(true)}
                      disabled={savingBlock}
                    >
                      Schedule Anyway
                    </button>
                  </div>
                </div>
              )}

              <div className="comp-field">
                <label htmlFor="ev-title">Block Title</label>
                <input
                  id="ev-title"
                  type="text"
                  required
                  disabled={!editable}
                  placeholder="e.g. Morning Study + Mock Test"
                  value={evTitle}
                  onChange={(e) => setEvTitle(e.target.value)}
                />
              </div>

              <div className="comp-row-2">
                <div className="comp-field">
                  <label htmlFor="ev-date">Date</label>
                  <input
                    id="ev-date"
                    type="date"
                    required
                    disabled={!editable}
                    value={evDate}
                    onChange={(e) => setEvDate(e.target.value)}
                  />
                </div>
                <div className="comp-field">
                  <label htmlFor="ev-color">Study Color</label>
                  <select
                    id="ev-color"
                    disabled={!editable}
                    value={evColor}
                    onChange={(e) => setEvColor(e.target.value)}
                  >
                    <option value="green">Emerald</option>
                    <option value="blue">Blue</option>
                    <option value="purple">Purple</option>
                    <option value="amber">Amber</option>
                  </select>
                </div>
              </div>

              <div className="comp-row-2">
                <div className="comp-field">
                  <label htmlFor="ev-start">Start Time</label>
                  <select
                    id="ev-start"
                    disabled={!editable}
                    value={evStartMin}
                    onChange={(e) => handleParentStartChange(Number(e.target.value))}
                  >
                    {timeOptionsStart.map((m) => (
                      <option key={m} value={m}>
                        {fmtMinute(m)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="comp-field">
                  <label htmlFor="ev-end">End Time</label>
                  <select
                    id="ev-end"
                    disabled={!editable}
                    value={evEndMin}
                    onChange={(e) => handleParentEndChange(Number(e.target.value))}
                  >
                    {timeOptionsEnd
                      .filter((m) => m > evStartMin)
                      .map((m) => (
                        <option key={m} value={m}>
                          {fmtMinute(m)}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="comp-split-head">
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>SECTIONS</span>
                {editable && (
                  <button type="button" className="comp-split-toggle" onClick={addModalSegment}>
                    + Add Section
                  </button>
                )}
              </div>

              {modalSegs.map((seg, idx) => (
                <div key={idx} className="comp-sub-box">
                  <div className="comp-sub-box-head">
                    <span>Sub-Activity {idx + 1}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ color: 'var(--c-muted)' }}>
                        {fmtMinute(seg.start_minute)} – {fmtMinute(seg.end_minute)}
                      </span>
                      {editable && modalSegs.length > 1 && (
                        <button
                          type="button"
                          className="comp-tile-icon-btn"
                          style={{ width: 22, height: 22, fontSize: 12 }}
                          title="Remove section"
                          onClick={() => removeModalSegment(idx)}
                        >
                          &times;
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="comp-row-2">
                    <div className="comp-field" style={{ marginBottom: 4 }}>
                      <label>Mode</label>
                      <select
                        disabled={!editable}
                        value={seg.mode}
                        onChange={(e) => updateModalSegment(idx, { mode: e.target.value })}
                      >
                        <option value="study">Study Mode</option>
                        <option value="mock">Mock Test (Exam)</option>
                      </select>
                    </div>
                    {seg.mode === 'study' ? (
                      <div className="comp-field" style={{ marginBottom: 4 }}>
                        <label>Topic / Note</label>
                        <input
                          type="text"
                          disabled={!editable}
                          placeholder="e.g. Quant Practice"
                          value={seg.title}
                          onChange={(e) => updateModalSegment(idx, { title: e.target.value })}
                        />
                      </div>
                    ) : (
                      <div className="comp-field" style={{ marginBottom: 4 }}>
                        <label>Select Mock Test</label>
                        <select
                          disabled={!editable}
                          value={seg.mock_test_id}
                          onChange={(e) => updateModalSegment(idx, { mock_test_id: e.target.value })}
                        >
                          {mockTests.length === 0 ? (
                            <option value="">No mock tests available</option>
                          ) : (
                            mockTests.map((m) => (
                              <option key={m.mock_test_id} value={m.mock_test_id}>
                                {m.mock_name}
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                    )}
                  </div>
                  <div className="comp-row-2">
                    <div className="comp-field" style={{ marginBottom: 0 }}>
                      <label>Start Time</label>
                      <select
                        disabled={!editable || idx === 0}
                        value={seg.start_minute}
                        onChange={(e) => updateModalSegment(idx, { start_minute: Number(e.target.value) })}
                      >
                        {timeOptionsStart
                          .filter((m) => m >= evStartMin && m < seg.end_minute)
                          .map((m) => (
                            <option key={m} value={m}>
                              {fmtMinute(m)}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div className="comp-field" style={{ marginBottom: 0 }}>
                      <label>End Time</label>
                      <select
                        disabled={!editable || idx === modalSegs.length - 1}
                        value={seg.end_minute}
                        onChange={(e) => updateModalSegment(idx, { end_minute: Number(e.target.value) })}
                      >
                        {timeOptionsEnd
                          .filter((m) => m > seg.start_minute && m <= evEndMin)
                          .map((m) => (
                            <option key={m} value={m}>
                              {fmtMinute(m)}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>
                </div>
              ))}

              {editable && (
                <div className="comp-modal-actions">
                  {editingBlockId && (
                    <button
                      type="button"
                      className="comp-btn-danger"
                      disabled={savingBlock}
                      onClick={handleDeleteBlock}
                    >
                      Delete
                    </button>
                  )}
                  {editingBlockId && (
                    <button
                      type="button"
                      className="gcal-pill-btn"
                      onClick={() => {
                        setEventModalOpen(false);
                        navigate(`/companion/plan/${planId}/day?date=${evDate}&block=${editingBlockId}`);
                      }}
                    >
                      Open in Day Plan
                    </button>
                  )}
                  <button type="submit" className="comp-btn-primary" disabled={savingBlock}>
                    {savingBlock ? 'Saving...' : 'Save Block'}
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Mock Test Window Modal */}
      {mockModal && (
        <div className="comp-modal-backdrop" onClick={() => setMockModal(null)}>
          <div className="comp-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="comp-modal-head">
              <div className="comp-modal-title">{mockModal.seg.title}</div>
              <button type="button" className="comp-close-x" onClick={() => setMockModal(null)}>
                &times;
              </button>
            </div>

            {mockModal.err && <div className="comp-alert err">{mockModal.err}</div>}

            {mockModal.status === 'open' && (
              <div className="comp-alert ok">
                <strong>Active Exam Window</strong> ({fmtMinute(mockModal.seg.start_minute)} –{' '}
                {fmtMinute(mockModal.seg.end_minute)})
                <div style={{ marginTop: 6 }}>
                  This Mock Test is open right now on {mockModal.block.block_date}. Click below to start your
                  session.
                </div>
              </div>
            )}

            {mockModal.status === 'locked' && (
              <div className="comp-alert warn">
                <strong>Locked Until {fmtMinute(mockModal.seg.start_minute)}</strong>
                <div style={{ marginTop: 6 }}>
                  Scheduled for {mockModal.block.block_date} from {fmtMinute(mockModal.seg.start_minute)} to{' '}
                  {fmtMinute(mockModal.seg.end_minute)}. You can only attempt it during that window.
                </div>
              </div>
            )}

            {mockModal.status === 'ended' && (
              <div className="comp-alert err">
                <strong>Exam Window Closed</strong>
                <div style={{ marginTop: 6 }}>
                  The scheduled window ({mockModal.block.block_date}, {fmtMinute(mockModal.seg.start_minute)} –{' '}
                  {fmtMinute(mockModal.seg.end_minute)}) has ended.
                </div>
              </div>
            )}

            <div className="comp-modal-actions">
              {editable && (
                <button
                  type="button"
                  className="gcal-pill-btn"
                  onClick={() => {
                    const b = mockModal.block;
                    setMockModal(null);
                    openEditBlockModal(b);
                  }}
                >
                  Edit Schedule
                </button>
              )}
              {mockModal.status === 'open' && (
                <button
                  type="button"
                  className="comp-btn-primary"
                  disabled={launchingMock}
                  onClick={handleLaunchMock}
                >
                  {launchingMock ? 'Starting...' : 'Attempt Mock Test Now'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Study Section Details Modal */}
      {studyModal && (
        <div className="comp-modal-backdrop" onClick={() => setStudyModal(null)}>
          <div className="comp-modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="comp-modal-head">
              <h3>Study Section Details</h3>
              <button type="button" className="comp-close-x" onClick={() => setStudyModal(null)}>
                &times;
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    padding: '3px 9px',
                    borderRadius: 99,
                    background: 'var(--c-accent-soft)',
                    color: 'var(--c-accent-text)',
                  }}
                >
                  &#128214; Study Mode
                </span>
                <span style={{ fontSize: 12, color: 'var(--c-muted)', fontWeight: 600 }}>
                  {studyModal.block.block_date} &bull; {fmtMinute(studyModal.seg.start_minute)} –{' '}
                  {fmtMinute(studyModal.seg.end_minute)}
                </span>
              </div>
              <div>
                <div style={{ fontSize: 11, color: 'var(--c-muted)', fontWeight: 600, marginBottom: 2 }}>
                  Block: {studyModal.block.title}
                </div>
                <div style={{ fontSize: 17, fontWeight: 800, lineHeight: 1.3 }}>
                  {(studyModal.seg.title || '').replace(/^Study Mode:\s*/i, '') || studyModal.block.title}
                </div>
              </div>
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: 'var(--c-surface-2)',
                  border: '1px solid var(--c-border)',
                  fontSize: 13,
                  lineHeight: 1.5,
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    color: 'var(--c-muted)',
                    marginBottom: 4,
                  }}
                >
                  What You Are Studying
                </div>
                {studyModal.seg.notes ||
                  `Focused study session covering ${(studyModal.seg.title || '').replace(/^Study Mode:\s*/i, '') || studyModal.block.title}.`}
              </div>
              <div className="comp-modal-actions">
                <button type="button" className="gcal-pill-btn" onClick={() => setStudyModal(null)}>
                  Close
                </button>
                {editable && (
                  <button
                    type="button"
                    className="comp-btn-primary"
                    onClick={() => {
                      const b = studyModal.block;
                      setStudyModal(null);
                      navigate(`/companion/plan/${planId}/day?date=${b.block_date}&block=${b.block_id}`);
                    }}
                  >
                    &#9998; Edit in Day Plan
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
