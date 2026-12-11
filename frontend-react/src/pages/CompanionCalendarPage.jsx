import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { logoutUser } from '../lib/supabase';
import '../styles/companion.css';

const SLOT_H = 52;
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

export function CompanionCalendarPage() {
  const { planId } = useParams();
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
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [activeRailTab, setActiveRailTab] = useState(null);

  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);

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
  const [evTitle, setEvTitle] = useState('');
  const [evDate, setEvDate] = useState('');
  const [evColor, setEvColor] = useState('green');
  const [evStartMin, setEvStartMin] = useState(540);
  const [evEndMin, setEvEndMin] = useState(600);
  const [isSplit, setIsSplit] = useState(false);
  const [splitMin, setSplitMin] = useState(570);
  const [sub1Mode, setSub1Mode] = useState('study');
  const [sub1Title, setSub1Title] = useState('');
  const [sub1MockId, setSub1MockId] = useState('');
  const [sub2Mode, setSub2Mode] = useState('mock');
  const [sub2Title, setSub2Title] = useState('');
  const [sub2MockId, setSub2MockId] = useState('');
  const [blockErr, setBlockErr] = useState('');
  const [conflictPrompt, setConflictPrompt] = useState(null);
  const [savingBlock, setSavingBlock] = useState(false);

  const [mockModal, setMockModal] = useState(null);
  const [launchingMock, setLaunchingMock] = useState(false);

  useEffect(() => {
    if (planId) {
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
      setAccountOpen(false);
    }
    document.addEventListener('click', handleOutsideClick);
    return () => document.removeEventListener('click', handleOutsideClick);
  }, []);

  const { data: meData } = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => apiFetch('/api/auth/me'),
  });
  const currentUser = meData?.user || null;

  const { data: plansData } = useQuery({
    queryKey: ['companion-plans'],
    queryFn: () => apiFetch('/api/companion/plans'),
  });
  const plans = plansData?.plans || [];
  const mockTests = plansData?.mock_tests || [];

  const activePlan = useMemo(
    () => plans.find((p) => p.plan_id === planId) || null,
    [plans, planId]
  );

  // If URL planId is missing/deleted once plans load, redirect back to Hub
  useEffect(() => {
    if (plansData && plans.length > 0 && !activePlan) {
      navigate('/companion', { replace: true });
    }
  }, [plansData, plans.length, activePlan, navigate]);

  const myRole = activePlan?.my_role || 'viewer';
  const editable = myRole === 'owner' || myRole === 'editor';

  // Compute date range for Day / Week / Month
  const { visibleDays, monthCells, queryStartDate, queryEndDate, headerTitle } = useMemo(() => {
    const todayIso = toIsoDate(now);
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
  }, [selectedDate, viewMode, now]);

  const { data: blocksData, isLoading: blocksLoading } = useQuery({
    queryKey: ['companion-blocks', planId, queryStartDate, queryEndDate],
    queryFn: () =>
      apiFetch(
        `/api/companion/plans/${planId}/blocks?start_date=${queryStartDate}&end_date=${queryEndDate}`
      ),
    enabled: Boolean(planId),
    refetchInterval: 5000,
  });

  const blocks = blocksData?.blocks || [];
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
    enabled: Boolean(planId) && activeRailTab === 'friends',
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
    const todayIso = toIsoDate(now);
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
  }, [miniMonthDate, now, selectedDate]);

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

  const splitOptions = useMemo(() => {
    const opts = [];
    for (let m = evStartMin + 15; m < evEndMin; m += 15) opts.push(m);
    return opts;
  }, [evStartMin, evEndMin]);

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

  function toggleOverlayPlan(targetPlanId) {
    if (targetPlanId === planId) return;
    setOverlayPlanIds((prev) => {
      const next = new Set(prev);
      if (next.has(targetPlanId)) next.delete(targetPlanId);
      else next.add(targetPlanId);
      return next;
    });
  }

  function toggleRailDrawer(tab) {
    if (rightCollapsed) setRightCollapsed(false);
    setActiveRailTab((prev) => (prev === tab ? null : tab));
  }

  function toggleRightRail() {
    setRightCollapsed((prev) => {
      const next = !prev;
      if (next) setActiveRailTab(null);
      return next;
    });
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

  function openNewBlockModal(dateIso, startM, endM) {
    if (!editable) return;
    const safeStart = Math.max(0, Math.min(1425, startM));
    const safeEnd = Math.min(1440, Math.max(safeStart + 15, endM));
    const defaultMock = mockTests[0]?.mock_test_id || '';
    const defaultSplit =
      safeEnd - safeStart >= 30
        ? Math.min(
            safeEnd - 15,
            Math.max(safeStart + 15, safeStart + Math.round(((safeEnd - safeStart) * 2) / 3 / 15) * 15)
          )
        : safeStart + 15;

    setEditingBlockId(null);
    setEvTitle('');
    setEvDate(dateIso);
    setEvColor('green');
    setEvStartMin(safeStart);
    setEvEndMin(safeEnd);
    setIsSplit(false);
    setSplitMin(defaultSplit);
    setSub1Mode('study');
    setSub1Title('');
    setSub1MockId(defaultMock);
    setSub2Mode('mock');
    setSub2Title('');
    setSub2MockId(defaultMock);
    setBlockErr('');
    setConflictPrompt(null);
    setEventModalOpen(true);
  }

  function openEditBlockModal(block) {
    const segs = block.segments || [];
    const s1 = segs[0] || {
      mode: 'study',
      title: block.title,
      start_minute: block.start_minute,
      end_minute: block.end_minute,
    };
    const defaultMock = mockTests[0]?.mock_test_id || '';

    setEditingBlockId(block.block_id);
    setEvTitle(block.title);
    setEvDate(block.block_date);
    setEvColor(block.color || 'green');
    setEvStartMin(block.start_minute);
    setEvEndMin(block.end_minute);
    setSub1Mode(s1.mode);
    setSub1Title(s1.mode === 'study' ? s1.title : '');
    setSub1MockId(s1.mock_test_id || defaultMock);

    if (segs.length === 2) {
      const s2 = segs[1];
      setIsSplit(true);
      setSplitMin(s1.end_minute);
      setSub2Mode(s2.mode);
      setSub2Title(s2.mode === 'study' ? s2.title : '');
      setSub2MockId(s2.mock_test_id || defaultMock);
    } else {
      setIsSplit(false);
      setSplitMin(
        Math.min(
          block.end_minute - 15,
          Math.max(
            block.start_minute + 15,
            block.start_minute + Math.round(((block.end_minute - block.start_minute) * 2) / 3 / 15) * 15
          )
        )
      );
      setSub2Mode('mock');
      setSub2Title('');
      setSub2MockId(defaultMock);
    }

    setBlockErr('');
    setConflictPrompt(null);
    setEventModalOpen(true);
  }

  function handleParentStartChange(nextStart) {
    setEvStartMin(nextStart);
    const nextEnd = evEndMin <= nextStart ? Math.min(1440, nextStart + 60) : evEndMin;
    if (nextEnd !== evEndMin) setEvEndMin(nextEnd);
    if (nextEnd - nextStart < 30) {
      setIsSplit(false);
    } else if (splitMin <= nextStart || splitMin >= nextEnd) {
      setSplitMin(Math.min(nextEnd - 15, Math.max(nextStart + 15, nextStart + 30)));
    }
  }

  function handleParentEndChange(nextEnd) {
    setEvEndMin(nextEnd);
    if (nextEnd - evStartMin < 30) {
      setIsSplit(false);
    } else if (splitMin <= evStartMin || splitMin >= nextEnd) {
      setSplitMin(Math.min(nextEnd - 15, Math.max(evStartMin + 15, evStartMin + 30)));
    }
  }

  function buildSegmentsPayload(parentTitle) {
    const getMockName = (id) => mockTests.find((m) => m.mock_test_id === id)?.mock_name || 'Mock Test';
    const buildOne = (mode, customTitle, mockId, sMin, eMin, fallback) => ({
      mode,
      title: mode === 'mock' ? getMockName(mockId) : customTitle.trim() || fallback,
      start_minute: sMin,
      end_minute: eMin,
      mock_test_id: mode === 'mock' ? mockId : null,
    });

    if (isSplit && evEndMin - evStartMin >= 30) {
      return [
        buildOne(sub1Mode, sub1Title, sub1MockId, evStartMin, splitMin, `${parentTitle} (Part 1)`),
        buildOne(sub2Mode, sub2Title, sub2MockId, splitMin, evEndMin, `${parentTitle} (Part 2)`),
      ];
    }
    return [buildOne(sub1Mode, sub1Title, sub1MockId, evStartMin, evEndMin, parentTitle)];
  }

  async function submitBlock(allowOverlap = false) {
    setBlockErr('');
    setConflictPrompt(null);
    setSavingBlock(true);

    try {
      const cleanTitle = evTitle.trim() || sub1Title.trim() || 'Study Block';
      const segments = buildSegmentsPayload(cleanTitle);
      for (const seg of segments) {
        if (seg.mode === 'mock' && !seg.mock_test_id) {
          throw new Error('Please select a Mock Test (or create one in Mock Tests first).');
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
      });

      const url = editingBlockId
        ? `/api/companion/blocks/${editingBlockId}`
        : `/api/companion/plans/${planId}/blocks`;
      const method = editingBlockId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body,
      });
      if (res.status === 409) {
        const data = await res.json().catch(() => ({}));
        setConflictPrompt(data.detail || 'This time overlaps with another study plan.');
        setSavingBlock(false);
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Could not save study block.');
      }

      await queryClient.invalidateQueries({ queryKey: ['companion-blocks', planId] });
      await queryClient.invalidateQueries({ queryKey: ['companion-plans'] });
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
      await queryClient.invalidateQueries({ queryKey: ['companion-plans'] });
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

  function handleSegmentClick(e, block, seg) {
    e.stopPropagation();
    if (seg.mode !== 'mock') {
      openEditBlockModal(block);
      return;
    }
    const status = getMockWindowStatus(block.block_date, seg.start_minute, seg.end_minute, now);
    setMockModal({ block, seg, status, err: '' });
  }

  async function handleLaunchMock() {
    if (!mockModal?.seg?.segment_id) return;
    setLaunchingMock(true);
    try {
      const res = await apiFetch(`/api/companion/segments/${mockModal.seg.segment_id}/start-mock`, {
        method: 'POST',
      });
      window.location.href = `/tests/${res.test_id}`;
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

  const userInitial = ((currentUser?.name || currentUser?.username || currentUser?.email || 'U')[0] || 'U').toUpperCase();

  const myPlans = plans.filter((p) => p.my_role === 'owner');
  const sharedPlans = plans.filter((p) => p.my_role !== 'owner');
  const visibleOverlayBlocks = busyBlocks.filter((b) => overlayPlanIds.has(b.plan_id));

  return (
    <div className="comp-theme-scope gcal-shell">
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
              &#9776;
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
              className="gcal-pill-btn"
              style={{ padding: '6px 12px' }}
              onClick={() => navigate('/companion')}
              title="Back to Companion Plans Hub"
            >
              Plans
            </button>
          </div>

          <button type="button" className="gcal-pill-btn" onClick={jumpToToday}>
            Today
          </button>
          <button type="button" className="gcal-icon-circle" onClick={() => navigateDate(-1)} title="Previous">
            &#8249;
          </button>
          <button type="button" className="gcal-icon-circle" onClick={() => navigateDate(1)} title="Next">
            &#8250;
          </button>
          <span className="gcal-date-label">{headerTitle}</span>
          {activePlan && (
            <span className="gcal-plan-chip" title={activePlan.title}>
              {activePlan.title}
            </span>
          )}
        </div>

        <div className="gcal-top-right">
          <button
            type="button"
            className="gcal-icon-circle"
            title="Search / invite people"
            onClick={() => {
              setLeftCollapsed(false);
              setTimeout(() => peopleInputRef.current?.focus(), 50);
            }}
          >
            &#128269;
          </button>

          <button
            type="button"
            className="gcal-icon-circle"
            title="Color legend"
            onClick={() =>
              alert(
                'Emerald = Study Mode\nAmber = Mock Test (can only be attempted during scheduled time window)\nDashed = Overlaid blocks from your other Companion plans'
              )
            }
          >
            &#63;
          </button>

          <button
            type="button"
            className="gcal-icon-circle"
            title="Collaborators & Share settings"
            onClick={() => toggleRailDrawer('friends')}
          >
            &#9881;
          </button>

          {/* Week v Dropdown */}
          <div className="gcal-view-dropdown-wrap">
            <button
              type="button"
              className="gcal-view-pill"
              onClick={(e) => {
                e.stopPropagation();
                setCreateMenuOpen(false);
                setAccountOpen(false);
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

          {/* Profile Avatar + Universal Account Popover */}
          <button
            type="button"
            className="gcal-avatar-ring"
            title="Account"
            onClick={(e) => {
              e.stopPropagation();
              setViewMenuOpen(false);
              setCreateMenuOpen(false);
              setAccountOpen((o) => !o);
            }}
          >
            <span className="gcal-avatar-inner">
              {currentUser?.avatar_url ? (
                <img src={currentUser.avatar_url} alt={currentUser.name || 'Avatar'} />
              ) : (
                userInitial
              )}
            </span>
          </button>

          {accountOpen && (
            <div className="gcal-account-popover" onClick={(e) => e.stopPropagation()}>
              <div className="gcal-acc-close-row">
                <button
                  type="button"
                  className="gcal-icon-circle"
                  style={{ width: 30, height: 30, fontSize: 16 }}
                  onClick={() => setAccountOpen(false)}
                >
                  &times;
                </button>
              </div>
              <div className="gcal-acc-card">
                <div className="gcal-acc-av-lg">
                  <div className="gcal-acc-av-in">
                    {currentUser?.avatar_url ? (
                      <img src={currentUser.avatar_url} alt={currentUser.name || 'Avatar'} />
                    ) : (
                      userInitial
                    )}
                  </div>
                  <button
                    type="button"
                    className="gcal-acc-pencil"
                    title="Edit Profile"
                    onClick={() => navigate('/profile')}
                  >
                    &#9998;
                  </button>
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>{currentUser?.name || 'User'}</div>
                  <div
                    style={{
                      fontSize: 12.5,
                      color: 'var(--c-muted)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {currentUser?.email || `@${currentUser?.username || 'user'}`}
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="gcal-acc-menu-btn"
                onClick={() => navigate('/profile')}
              >
                <span>&#9998;</span>
                <span>Manage Account &amp; Password</span>
              </button>

              <button
                type="button"
                className="gcal-acc-menu-btn"
                style={{ color: 'var(--c-rose)' }}
                onClick={() => logoutUser()}
              >
                <span>&#8618;</span>
                <span>Sign out</span>
              </button>
            </div>
          )}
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
                setAccountOpen(false);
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
          <form onSubmit={handlePeopleInviteSubmit}>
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

          {/* My Plans checkboxes */}
          <div className="gcal-list-group">
            <div className="gcal-group-head">
              <span>My plans</span>
              <span>&#9652;</span>
            </div>
            {myPlans.map((p) => {
              const isActive = p.plan_id === planId;
              const checked = isActive || overlayPlanIds.has(p.plan_id);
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
                const checked = isActive || overlayPlanIds.has(p.plan_id);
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
        <section className="gcal-center">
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
                    const cellBlocks = blocks.filter((b) => b.block_date === cell.iso);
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
                  <div className="gcal-gutter-head">Time</div>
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
                    {Array.from({ length: 24 }, (_, h) => (
                      <div key={h} className="gcal-time-label">
                        {fmtMinute(h * 60)}
                      </div>
                    ))}
                    {hasTodayVisible && (
                      <div className="gcal-now-badge" style={{ top: nowTopPx }}>
                        {fmtShortNow(now)}
                      </div>
                    )}
                  </div>

                  {visibleDays.map((d) => {
                    const dayBlocks = blocks.filter((b) => b.block_date === d.iso);
                    const dayOverlay = visibleOverlayBlocks.filter((b) => b.block_date === d.iso);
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
                          const segs =
                            block.segments && block.segments.length > 0
                              ? block.segments.slice(0, 2)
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
                              className="gcal-event-block"
                              style={{ top, height }}
                              onMouseDown={(e) => e.stopPropagation()}
                            >
                              {editable && (
                                <button
                                  type="button"
                                  className="gcal-edit-fab"
                                  title="Edit block"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openEditBlockModal(block);
                                  }}
                                >
                                  &#9998;
                                </button>
                              )}

                              <div className="gcal-split-body">
                                {segs.map((seg) => {
                                  const segDur = Math.max(15, seg.end_minute - seg.start_minute);
                                  const pct = (segDur / totalDur) * 100;
                                  const segPx = (segDur / totalDur) * height;
                                  const isCompact = segPx < 42;
                                  const colorClass =
                                    seg.mode === 'mock'
                                      ? 'mock'
                                      : block.color === 'blue' || block.color === 'purple'
                                        ? block.color
                                        : 'study';

                                  const mockStatus =
                                    seg.mode === 'mock'
                                      ? getMockWindowStatus(block.block_date, seg.start_minute, seg.end_minute, now)
                                      : null;

                                  const badge =
                                    seg.mode === 'mock' ? (
                                      mockStatus === 'open' ? (
                                        <span className="gcal-lock-pill open">&#128275; Attempt Now</span>
                                      ) : mockStatus === 'ended' ? (
                                        <span className="gcal-lock-pill ended">Ended</span>
                                      ) : (
                                        <span className="gcal-lock-pill locked">
                                          &#128274; {fmtMinute(seg.start_minute)}
                                        </span>
                                      )
                                    ) : null;

                                  if (isCompact) {
                                    return (
                                      <div
                                        key={seg.segment_id || seg.position}
                                        className={`gcal-sub compact ${colorClass}`}
                                        style={{ flex: `0 0 ${pct}%` }}
                                        onClick={(e) => handleSegmentClick(e, block, seg)}
                                        title={`${seg.title} (${fmtMinute(seg.start_minute)} – ${fmtMinute(
                                          seg.end_minute
                                        )})`}
                                      >
                                        <div className="gcal-ev-title">{seg.title || block.title}</div>
                                        {badge}
                                      </div>
                                    );
                                  }

                                  return (
                                    <div
                                      key={seg.segment_id || seg.position}
                                      className={`gcal-sub ${colorClass}`}
                                      style={{ flex: `0 0 ${pct}%` }}
                                      onClick={(e) => handleSegmentClick(e, block, seg)}
                                      title={`${seg.title} (${fmtMinute(seg.start_minute)} – ${fmtMinute(
                                        seg.end_minute
                                      )})`}
                                    >
                                      <div className="gcal-sub-top">
                                        <span className="gcal-kind">
                                          {seg.mode === 'mock' ? 'Mock Test' : 'Study Mode'} •{' '}
                                          {fmtMinute(seg.start_minute)} – {fmtMinute(seg.end_minute)}
                                        </span>
                                        {badge}
                                      </div>
                                      <div className="gcal-ev-title">{seg.title || block.title}</div>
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
            className="gcal-rail-btn"
            title={rightCollapsed ? 'Show side panel' : 'Hide side panel'}
            onClick={toggleRightRail}
          >
            {rightCollapsed ? '‹' : '›'}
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
                <span style={{ fontSize: 12.5, fontWeight: 700 }}>Activities Inside Block (Max 2)</span>
                {editable && (
                  <button
                    type="button"
                    className="comp-split-toggle"
                    disabled={evEndMin - evStartMin < 30}
                    onClick={() => setIsSplit((s) => !s)}
                  >
                    {isSplit ? 'Combine into 1 Activity' : '+ Split into 2 Parts'}
                  </button>
                )}
              </div>

              {isSplit && splitOptions.length > 0 && (
                <div className="comp-field">
                  <label htmlFor="ev-split-time">Split Time (Part 1 ends / Part 2 starts)</label>
                  <select
                    id="ev-split-time"
                    disabled={!editable}
                    value={splitMin}
                    onChange={(e) => setSplitMin(Number(e.target.value))}
                  >
                    {splitOptions.map((m) => (
                      <option key={m} value={m}>
                        {fmtMinute(m)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="comp-sub-box">
                <div className="comp-sub-box-head">
                  <span>{isSplit ? 'Sub-Activity 1 (First Part)' : 'Activity'}</span>
                  <span style={{ color: 'var(--c-muted)' }}>
                    {fmtMinute(evStartMin)} – {fmtMinute(isSplit ? splitMin : evEndMin)}
                  </span>
                </div>
                <div className="comp-row-2">
                  <div className="comp-field" style={{ marginBottom: 4 }}>
                    <label>Mode</label>
                    <select disabled={!editable} value={sub1Mode} onChange={(e) => setSub1Mode(e.target.value)}>
                      <option value="study">Study Mode</option>
                      <option value="mock">Mock Test (Exam)</option>
                    </select>
                  </div>
                  {sub1Mode === 'study' ? (
                    <div className="comp-field" style={{ marginBottom: 4 }}>
                      <label>Topic / Note</label>
                      <input
                        type="text"
                        disabled={!editable}
                        placeholder="e.g. Quant Practice"
                        value={sub1Title}
                        onChange={(e) => setSub1Title(e.target.value)}
                      />
                    </div>
                  ) : (
                    <div className="comp-field" style={{ marginBottom: 4 }}>
                      <label>Select Mock Test</label>
                      <select disabled={!editable} value={sub1MockId} onChange={(e) => setSub1MockId(e.target.value)}>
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
                {sub1Mode === 'mock' && (
                  <div style={{ fontSize: 11.5, color: 'var(--c-amber)', marginTop: 4 }}>
                    Mock Test can only be attempted during its exact scheduled time window.
                  </div>
                )}
              </div>

              {isSplit && (
                <div className="comp-sub-box">
                  <div className="comp-sub-box-head">
                    <span>Sub-Activity 2 (Second Part)</span>
                    <span style={{ color: 'var(--c-muted)' }}>
                      {fmtMinute(splitMin)} – {fmtMinute(evEndMin)}
                    </span>
                  </div>
                  <div className="comp-row-2">
                    <div className="comp-field" style={{ marginBottom: 4 }}>
                      <label>Mode</label>
                      <select disabled={!editable} value={sub2Mode} onChange={(e) => setSub2Mode(e.target.value)}>
                        <option value="study">Study Mode</option>
                        <option value="mock">Mock Test (Exam)</option>
                      </select>
                    </div>
                    {sub2Mode === 'study' ? (
                      <div className="comp-field" style={{ marginBottom: 4 }}>
                        <label>Topic / Note</label>
                        <input
                          type="text"
                          disabled={!editable}
                          placeholder="e.g. Revision"
                          value={sub2Title}
                          onChange={(e) => setSub2Title(e.target.value)}
                        />
                      </div>
                    ) : (
                      <div className="comp-field" style={{ marginBottom: 4 }}>
                        <label>Select Mock Test</label>
                        <select disabled={!editable} value={sub2MockId} onChange={(e) => setSub2MockId(e.target.value)}>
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
                  {sub2Mode === 'mock' && (
                    <div style={{ fontSize: 11.5, color: 'var(--c-amber)', marginTop: 4 }}>
                      Mock Test can only be attempted during its exact scheduled time window.
                    </div>
                  )}
                </div>
              )}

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
    </div>
  );
}
