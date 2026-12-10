import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { useTheme } from '../context/ThemeContext';
import { ProfileDrawer } from '../components/ProfileDrawer';
import '../styles/companion.css';

const SLOT_H = 52;
const DOW_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toIsoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function buildWeekDays(offsetDays = 0) {
  const now = new Date();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays);
  const dayOfWeek = (base.getDay() + 6) % 7;
  const monday = new Date(base);
  monday.setDate(base.getDate() - dayOfWeek);

  const todayIso = toIsoDate(now);
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const iso = toIsoDate(d);
    days.push({
      iso,
      dow: DOW_NAMES[d.getDay()],
      dom: d.getDate(),
      month: MON_NAMES[d.getMonth()],
      year: d.getFullYear(),
      today: iso === todayIso,
    });
  }
  return days;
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

export function CompanionPage() {
  const { inviteCode } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { isDark, toggleTheme } = useTheme();

  const calBodyRef = useRef(null);
  const hasCenteredRef = useRef(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [weekOffsetDays, setWeekOffsetDays] = useState(0);
  const [viewMode, setViewMode] = useState('week');
  const [selectedDayIdx, setSelectedDayIdx] = useState(() => {
    const idx = buildWeekDays(0).findIndex((d) => d.today);
    return idx >= 0 ? idx : 0;
  });
  const [activePlanId, setActivePlanId] = useState('');
  const [now, setNow] = useState(() => new Date());
  const [dragPreview, setDragPreview] = useState(null);

  // Modals
  const [newPlanOpen, setNewPlanOpen] = useState(false);
  const [newPlanTitle, setNewPlanTitle] = useState('');
  const [newPlanInviteRole, setNewPlanInviteRole] = useState('viewer');
  const [creatingPlan, setCreatingPlan] = useState(false);
  const [planFormErr, setPlanFormErr] = useState('');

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

  const [shareOpen, setShareOpen] = useState(false);
  const [inviteIdent, setInviteIdent] = useState('');
  const [inviteRole, setInviteRole] = useState('editor');
  const [shareMsg, setShareMsg] = useState({ text: '', type: '' });
  const [copiedLink, setCopiedLink] = useState(false);

  const [mockModal, setMockModal] = useState(null);
  const [launchingMock, setLaunchingMock] = useState(false);

  const days = useMemo(() => buildWeekDays(weekOffsetDays), [weekOffsetDays]);
  const startDate = days[0].iso;
  const endDate = days[6].iso;

  const { data: meData } = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => apiFetch('/api/auth/me'),
  });
  const currentUser = meData?.user || null;

  const { data: plansData, isLoading: plansLoading } = useQuery({
    queryKey: ['companion-plans'],
    queryFn: () => apiFetch('/api/companion/plans'),
  });
  const plans = plansData?.plans || [];
  const mockTests = plansData?.mock_tests || [];

  // Auto-select first plan when plans load
  useEffect(() => {
    if (!activePlanId && plans.length > 0) {
      setActivePlanId(plans[0].plan_id);
    } else if (activePlanId && plans.length > 0 && !plans.some((p) => p.plan_id === activePlanId)) {
      setActivePlanId(plans[0].plan_id);
    }
  }, [plans, activePlanId]);

  // Handle invite link /companion/join/:inviteCode
  useEffect(() => {
    if (!inviteCode) return;
    apiFetch(`/api/companion/join/${encodeURIComponent(inviteCode)}`, { method: 'POST' })
      .then((res) => {
        queryClient.invalidateQueries({ queryKey: ['companion-plans'] });
        if (res.plan?.plan_id) {
          setActivePlanId(res.plan.plan_id);
        }
        navigate('/companion', { replace: true });
      })
      .catch(() => {
        navigate('/companion', { replace: true });
      });
  }, [inviteCode, navigate, queryClient]);

  const activePlan = useMemo(
    () => plans.find((p) => p.plan_id === activePlanId) || null,
    [plans, activePlanId]
  );
  const myRole = activePlan?.my_role || 'viewer';
  const editable = myRole === 'owner' || myRole === 'editor';

  const { data: blocksData } = useQuery({
    queryKey: ['companion-blocks', activePlanId, startDate, endDate],
    queryFn: () =>
      apiFetch(
        `/api/companion/plans/${activePlanId}/blocks?start_date=${startDate}&end_date=${endDate}`
      ),
    enabled: Boolean(activePlanId),
    refetchInterval: 5000,
  });

  const blocks = blocksData?.blocks || [];
  const busyBlocks = blocksData?.busy_blocks || [];

  const { data: membersData, refetch: refetchMembers } = useQuery({
    queryKey: ['companion-members', activePlanId],
    queryFn: () => apiFetch(`/api/companion/plans/${activePlanId}/members`),
    enabled: Boolean(activePlanId) && shareOpen,
  });

  // Live clock tick every 30s
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(id);
  }, []);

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
    if (!plansLoading && !hasCenteredRef.current && calBodyRef.current) {
      hasCenteredRef.current = true;
      requestAnimationFrame(() => scrollToCurrentTime(false));
    }
  }, [plansLoading]);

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

  function openNewPlanModal() {
    setNewPlanTitle('');
    setNewPlanInviteRole('viewer');
    setPlanFormErr('');
    setNewPlanOpen(true);
  }

  async function handleCreatePlan(e) {
    e.preventDefault();
    setPlanFormErr('');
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
      if (res.plan?.plan_id) {
        setActivePlanId(res.plan.plan_id);
      }
      setNewPlanOpen(false);
    } catch (err) {
      setPlanFormErr(err.message || 'Could not create study plan.');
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
        : `/api/companion/plans/${activePlanId}/blocks`;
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

      await queryClient.invalidateQueries({ queryKey: ['companion-blocks', activePlanId] });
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
      await queryClient.invalidateQueries({ queryKey: ['companion-blocks', activePlanId] });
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

  async function handleInviteMember(e) {
    e.preventDefault();
    setShareMsg({ text: '', type: '' });
    if (!inviteIdent.trim()) return;
    try {
      await apiFetch(`/api/companion/plans/${activePlanId}/members`, {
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
        await apiFetch(`/api/companion/plans/${activePlanId}/members/${memberUserId}`, {
          method: 'DELETE',
        });
      } else {
        await apiFetch(`/api/companion/plans/${activePlanId}/members/${memberUserId}`, {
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
      await apiFetch(`/api/companion/plans/${activePlanId}`, {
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
    const link = `${window.location.origin}/companion/join/${code}`;
    navigator.clipboard?.writeText(link).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  }

  const visibleDays = viewMode === 'week' ? days : [days[selectedDayIdx]];
  const dateLabel =
    viewMode === 'day'
      ? `${days[selectedDayIdx].dow}, ${days[selectedDayIdx].month} ${days[selectedDayIdx].dom}, ${days[selectedDayIdx].year}`
      : `${days[0].month} ${days[0].dom} – ${days[6].month} ${days[6].dom}, ${days[6].year}`;

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const nowTopPx = (nowMin / 60) * SLOT_H;
  const hasTodayVisible = visibleDays.some((d) => d.today);

  const userInitial = ((currentUser?.name || currentUser?.username || currentUser?.email || 'U')[0] || 'U').toUpperCase();

  return (
    <div className="companion-page">
      <div className="comp-topbar">
        <div className="comp-topbar-left">
          <select
            className="comp-plan-select"
            value={activePlanId}
            onChange={(e) => setActivePlanId(e.target.value)}
            aria-label="Select study plan"
          >
            {plans.map((p) => (
              <option key={p.plan_id} value={p.plan_id}>
                {p.title} ({p.my_role === 'owner' ? 'Owner' : p.my_role === 'editor' ? 'Can Edit' : 'View Only'})
              </option>
            ))}
          </select>

          <button type="button" className="comp-btn-ghost" onClick={openNewPlanModal}>
            + New Plan
          </button>

          <div className="comp-date-nav">
            <button
              type="button"
              className="comp-btn-ghost"
              onClick={() => {
                setWeekOffsetDays(0);
                const tIdx = buildWeekDays(0).findIndex((d) => d.today);
                if (tIdx >= 0) setSelectedDayIdx(tIdx);
                requestAnimationFrame(() => scrollToCurrentTime(true));
              }}
            >
              Today
            </button>
            <button
              type="button"
              className="comp-btn-ghost"
              onClick={() => setWeekOffsetDays((w) => w - (viewMode === 'day' ? 1 : 7))}
            >
              &#9664;
            </button>
            <button
              type="button"
              className="comp-btn-ghost"
              onClick={() => setWeekOffsetDays((w) => w + (viewMode === 'day' ? 1 : 7))}
            >
              &#9654;
            </button>
            <span className="comp-date-label">{dateLabel}</span>
          </div>
        </div>

        <div className="comp-topbar-right">
          <div className="comp-segmented">
            <button
              type="button"
              className={`comp-seg-btn${viewMode === 'day' ? ' active' : ''}`}
              onClick={() => {
                setViewMode('day');
                requestAnimationFrame(() => scrollToCurrentTime(false));
              }}
            >
              Day
            </button>
            <button
              type="button"
              className={`comp-seg-btn${viewMode === 'week' ? ' active' : ''}`}
              onClick={() => {
                setViewMode('week');
                requestAnimationFrame(() => scrollToCurrentTime(false));
              }}
            >
              Week
            </button>
          </div>

          {editable && (
            <button
              type="button"
              className="comp-btn-accent"
              onClick={() => {
                const startM = Math.min(1380, now.getHours() * 60);
                openNewBlockModal(days[selectedDayIdx].iso, startM, startM + 60);
              }}
            >
              + New Block
            </button>
          )}

          {activePlan?.members?.length > 0 && (
            <div className="comp-avatar-stack" title={activePlan.members.map((m) => m.name || m.username).join(', ')}>
              {activePlan.members.slice(0, 4).map((m, idx) => {
                const colors = ['#2ebd66', '#3b82f6', '#8b5cf6', '#f59e0b'];
                return (
                  <div key={m.user_id} className="comp-mini-av" style={{ background: colors[idx % colors.length] }}>
                    {m.avatar_url ? (
                      <img src={m.avatar_url} alt={m.name || m.username} />
                    ) : (
                      (m.name || m.username || 'U')[0].toUpperCase()
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {myRole === 'owner' && (
            <button type="button" className="comp-btn-ghost" onClick={() => setShareOpen(true)}>
              &#128101; Share
            </button>
          )}

          <button type="button" className="comp-btn-ghost" onClick={toggleTheme}>
            <span>{isDark ? '☀️' : '🌙'}</span>
            <span>{isDark ? 'Light Mode' : 'Dark Mode'}</span>
          </button>

          <div className="comp-user-avatar" onClick={() => setDrawerOpen(true)} title="Profile & Logout">
            {userInitial}
          </div>
        </div>
      </div>

      <div className="comp-subbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className={`comp-role-badge${myRole === 'viewer' ? ' viewer' : ''}`}>
            {myRole === 'owner'
              ? 'Owner • Full Access'
              : myRole === 'editor'
                ? 'Can Edit • Co-Planner'
                : 'View Only'}
          </span>
          <span>
            {editable
              ? 'Click or drag on the timeline to schedule Study Mode or time-locked Mock Tests'
              : 'Read-only access — you can attempt scheduled Mock Tests during their active window'}
          </span>
        </div>
        <div className="comp-legend">
          <span className="comp-legend-dot">
            <span style={{ background: '#2ebd66' }} /> Study Mode
          </span>
          <span className="comp-legend-dot">
            <span style={{ background: '#f59e0b' }} /> Mock Test (Time-Locked)
          </span>
          <span className="comp-legend-dot">
            <span style={{ background: '#64748b' }} /> Other Plan Busy
          </span>
        </div>
      </div>

      <div ref={calBodyRef} className="comp-cal-body">
        <div className={`comp-header-row ${viewMode}`}>
          <div className="comp-gutter-head">Time</div>
          {visibleDays.map((d) => {
            const dayIdx = days.findIndex((x) => x.iso === d.iso);
            return (
              <div
                key={d.iso}
                className={`comp-day-head${d.today ? ' today' : ''}`}
                onClick={() => {
                  if (dayIdx >= 0) setSelectedDayIdx(dayIdx);
                }}
              >
                <div className="dow">{d.dow}</div>
                <div className="dom">{d.dom}</div>
              </div>
            );
          })}
        </div>

        <div className={`comp-grid-wrap ${viewMode}`}>
          <div className="comp-time-gutter">
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="comp-time-label">
                {fmtMinute(h * 60)}
              </div>
            ))}
            {hasTodayVisible && (
              <div className="comp-now-badge" style={{ top: nowTopPx }}>
                {fmtShortNow(now)}
              </div>
            )}
          </div>

          {visibleDays.map((d) => {
            const dayBlocks = blocks.filter((b) => b.block_date === d.iso);
            const dayBusy = busyBlocks.filter((b) => b.block_date === d.iso);
            const showPreview = dragPreview && dragPreview.dayIso === d.iso;

            return (
              <div
                key={d.iso}
                className={`comp-day-col${d.today ? ' today-col' : ''}`}
                onMouseDown={(e) => handleColumnMouseDown(e, d.iso)}
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className={`comp-hour-slot${editable ? '' : ' readonly'}`} />
                ))}

                {dayBusy.map((busy) => {
                  const top = (busy.start_minute / 60) * SLOT_H + 2;
                  const height = Math.max(((busy.end_minute - busy.start_minute) / 60) * SLOT_H - 4, 22);
                  return (
                    <div
                      key={busy.block_id}
                      className="comp-busy-block"
                      style={{ top, height }}
                      title={`Busy in ${busy.plan_title}: ${busy.title}`}
                    >
                      Busy ({busy.plan_title}): {busy.title}
                    </div>
                  );
                })}

                {showPreview && (
                  <div
                    className="comp-drag-preview"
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
                      className="comp-event-block"
                      style={{ top, height }}
                      onMouseDown={(e) => e.stopPropagation()}
                    >
                      {editable && (
                        <button
                          type="button"
                          className="comp-edit-fab"
                          title="Edit block"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditBlockModal(block);
                          }}
                        >
                          &#9998;
                        </button>
                      )}

                      <div className="comp-split-body">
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
                                <span className="comp-lock-pill open">&#128275; Attempt Now</span>
                              ) : mockStatus === 'ended' ? (
                                <span className="comp-lock-pill ended">Ended</span>
                              ) : (
                                <span className="comp-lock-pill locked">&#128274; {fmtMinute(seg.start_minute)}</span>
                              )
                            ) : null;

                          if (isCompact) {
                            return (
                              <div
                                key={seg.segment_id || seg.position}
                                className={`comp-sub compact ${colorClass}`}
                                style={{ flex: `0 0 ${pct}%` }}
                                onClick={(e) => handleSegmentClick(e, block, seg)}
                                title={`${seg.title} (${fmtMinute(seg.start_minute)} – ${fmtMinute(seg.end_minute)})`}
                              >
                                <div className="comp-ev-title">{seg.title || block.title}</div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                                  <span className="comp-time-inline">{fmtMinute(seg.start_minute)}</span>
                                  {badge}
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div
                              key={seg.segment_id || seg.position}
                              className={`comp-sub ${colorClass}`}
                              style={{ flex: `0 0 ${pct}%` }}
                              onClick={(e) => handleSegmentClick(e, block, seg)}
                              title={`${seg.title} (${fmtMinute(seg.start_minute)} – ${fmtMinute(seg.end_minute)})`}
                            >
                              <div className="comp-sub-top">
                                <span className="comp-kind">
                                  {seg.mode === 'mock' ? 'Mock Test' : 'Study Mode'} • {fmtMinute(seg.start_minute)} –{' '}
                                  {fmtMinute(seg.end_minute)}
                                </span>
                                {badge}
                              </div>
                              <div className="comp-ev-title">{seg.title || block.title}</div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {d.today && (
                  <div className="comp-now-line" style={{ top: nowTopPx }}>
                    <div className="comp-now-dot" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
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
              {planFormErr && <div className="comp-alert err">{planFormErr}</div>}
              <div className="comp-field">
                <label htmlFor="new-plan-title">Plan Name</label>
                <input
                  id="new-plan-title"
                  type="text"
                  required
                  placeholder="e.g. Weekend Mock Sprint with Rahul"
                  value={newPlanTitle}
                  onChange={(e) => setNewPlanTitle(e.target.value)}
                />
              </div>
              <div className="comp-field">
                <label htmlFor="new-plan-invite-role">Default Invite Link Permission</label>
                <select
                  id="new-plan-invite-role"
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

      {/* Add / Edit Study Block Modal */}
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
                    <button
                      type="button"
                      className="comp-btn-ghost"
                      onClick={() => setConflictPrompt(null)}
                    >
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

              {/* Activity 1 */}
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
                    <select
                      disabled={!editable}
                      value={sub1Mode}
                      onChange={(e) => setSub1Mode(e.target.value)}
                    >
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
                      <select
                        disabled={!editable}
                        value={sub1MockId}
                        onChange={(e) => setSub1MockId(e.target.value)}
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
                {sub1Mode === 'mock' && (
                  <div style={{ fontSize: 11.5, color: 'var(--c-amber)', marginTop: 4 }}>
                    Mock Test can only be attempted during its exact scheduled time window.
                  </div>
                )}
              </div>

              {/* Activity 2 (when split) */}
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
                      <select
                        disabled={!editable}
                        value={sub2Mode}
                        onChange={(e) => setSub2Mode(e.target.value)}
                      >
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
                        <select
                          disabled={!editable}
                          value={sub2MockId}
                          onChange={(e) => setSub2MockId(e.target.value)}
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
                  className="comp-btn-ghost"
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

      {/* Share & Permissions Modal */}
      {shareOpen && (
        <div className="comp-modal-backdrop" onClick={() => setShareOpen(false)}>
          <div className="comp-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="comp-modal-head">
              <div className="comp-modal-title">Share &amp; Permissions</div>
              <button type="button" className="comp-close-x" onClick={() => setShareOpen(false)}>
                &times;
              </button>
            </div>

            {shareMsg.text && <div className={`comp-alert ${shareMsg.type}`}>{shareMsg.text}</div>}

            <form className="comp-field" onSubmit={handleInviteMember}>
              <label htmlFor="share-invite-input">Invite friend by @username or email</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="share-invite-input"
                  type="text"
                  placeholder="@friend_username or email"
                  value={inviteIdent}
                  onChange={(e) => setInviteIdent(e.target.value)}
                />
                <select
                  style={{ width: 120, flexShrink: 0 }}
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                >
                  <option value="editor">Can Edit</option>
                  <option value="viewer">View Only</option>
                </select>
                <button
                  type="submit"
                  className="comp-btn-primary"
                  style={{ flex: '0 0 auto', padding: '0 16px' }}
                >
                  Invite
                </button>
              </div>
            </form>

            <div
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                textTransform: 'uppercase',
                color: 'var(--c-muted)',
                margin: '12px 0 6px',
              }}
            >
              People with access
            </div>

            <div>
              {(membersData?.members || activePlan?.members || []).map((m) => (
                <div key={m.user_id} className="comp-collab-row">
                  <div className="comp-collab-user">
                    <div
                      className="comp-mini-av"
                      style={{ width: 34, height: 34, background: '#2ebd66', marginLeft: 0 }}
                    >
                      {(m.name || m.username || 'U')[0].toUpperCase()}
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>{m.name || m.username}</div>
                      <div style={{ fontSize: 12, color: 'var(--c-muted)' }}>@{m.username}</div>
                    </div>
                  </div>
                  {m.role === 'owner' ? (
                    <span className="comp-role-badge">Owner</span>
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

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginTop: 14,
                paddingTop: 14,
                borderTop: '1px solid var(--c-border)',
                gap: 8,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, color: 'var(--c-muted)' }}>Link joins as:</span>
                <select
                  className="comp-collab-select"
                  value={membersData?.invite_role || activePlan?.invite_role || 'viewer'}
                  onChange={(e) => handleInviteLinkRoleChange(e.target.value)}
                >
                  <option value="viewer">View Only</option>
                  <option value="editor">Can Edit</option>
                </select>
              </div>
              <button type="button" className="comp-btn-ghost" onClick={copyInviteUrl}>
                {copiedLink ? 'Copied!' : 'Copy Invite Link'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ProfileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </div>
  );
}
