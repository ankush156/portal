import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import '../styles/companion.css';

const MON_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const BATCH_COLORS = ['#10b981', '#6366f1', '#f59e0b', '#ec4899', '#06b6d4', '#84cc16'];

function toIsoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDate(iso) {
  const [y, m, d] = (iso || '').split('-').map(Number);
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d);
}

function fmtMinute(m) {
  const h24 = Math.floor(m / 60);
  const mins = m % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${suffix}`;
}

function defaultQuestionConfig(mockId = '') {
  return {
    batches: mockId
      ? [{ id: `b_${Date.now()}`, kind: 'existing', label: 'Existing Mock', mock_test_id: mockId, count: 25 }]
      : [],
    revision: { enabled: false, subject_id: 'all', count: 10 },
  };
}

export function CompanionDayEditorPage({embedded=null}={}) {
  const { planId:routePlanId } = useParams();
  const planId=embedded?.planId||routePlanId;
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const loadedKeyRef = useRef('');

  const { data: meData } = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => apiFetch('/api/auth/me'),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const user = meData?.user || meData || null;

  const initialDate = embedded?.date || searchParams.get('date') || toIsoDate(new Date());
  const initialBlockId = embedded?.blockId || searchParams.get('block') || null;

  const [selectedIso, setSelectedIso] = useState(initialDate);
  const [miniMonthDate, setMiniMonthDate] = useState(() => {
    const d = parseIsoDate(initialDate);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const [editingId, setEditingId] = useState(initialBlockId);
  const [editingVersion, setEditingVersion] = useState(null);
  const [detailOnly, setDetailOnly] = useState(false);
  const [focusedSegIdx, setFocusedSegIdx] = useState(0);

  const [blockTitle, setBlockTitle] = useState('');
  const [blockColor, setBlockColor] = useState('green');
  const [startMin, setStartMin] = useState(540);
  const [endMin, setEndMin] = useState(720);
  const [segments, setSegments] = useState([]);
  const [saveMsg, setSaveMsg] = useState('');
  const [saveErr, setSaveErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [repeat,setRepeat]=useState({mode:'none',interval:1,end:'count',count:3});
  const [seriesScope,setSeriesScope]=useState('one');

  // Mock Detail Mode composer states
  const [mockTab, setMockTab] = useState('existing');
  const [exSubj, setExSubj] = useState('All');
  const [exCat, setExCat] = useState('All');
  const [exSearch, setExSearch] = useState('');
  const [exMockId, setExMockId] = useState('');
  const [exCount, setExCount] = useState(25);

  const [tierSubj, setTierSubj] = useState('');
  const [tierSubSubj, setTierSubSubj] = useState('');
  const [tierTopic, setTierTopic] = useState('');
  const [tierSubTopic, setTierSubTopic] = useState('');
  const [tierCount, setTierCount] = useState(15);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [tierDiff, setTierDiff] = useState('all');
  const [tierSource, setTierSource] = useState('all');
  const [tierHistory, setTierHistory] = useState('all');

  const [bulkText, setBulkText] = useState('');
  const [bulkCount, setBulkCount] = useState(10);

  const { data: plansData } = useQuery({
    queryKey: ['companion-plans'],
    queryFn: () => apiFetch('/api/companion/plans'),
  });

  const activePlan = useMemo(
    () => (plansData?.plans || []).find((p) => p.plan_id === planId) || null,
    [plansData, planId]
  );
  const mockTests = plansData?.mock_tests || [];
  const editable = activePlan ? ['owner','admin','editor'].includes(activePlan.my_role) : true;

  const { data: blocksData, isLoading: loadingBlocks } = useQuery({
    queryKey: ['companion-blocks', planId, selectedIso],
    queryFn: () =>
      apiFetch(`/api/companion/plans/${planId}/blocks?start_date=${selectedIso}&end_date=${selectedIso}`),
    enabled: Boolean(planId && selectedIso),
  });

  const dayBlocks = blocksData?.blocks || [];

  const { data: hierarchy } = useQuery({
    queryKey: ['hierarchy'],
    queryFn: () => apiFetch('/api/hierarchy'),
    staleTime: 5 * 60_000,
  });

  const subjects = hierarchy?.subjects || [];
  const subSubjects = (hierarchy?.subSubjects || []).filter((s) => s.subjectId === Number(tierSubj));
  const topics = (hierarchy?.topics || []).filter((t) => t.subSubjectId === Number(tierSubSubj));
  const subTopics = (hierarchy?.subTopics || []).filter((st) => st.topicId === Number(tierTopic));

  const timeOptionsStart = useMemo(() => {
    const out = [];
    for (let m = 0; m < 1440; m += 15) out.push(m);
    return out;
  }, []);
  const timeOptionsEnd = useMemo(() => {
    const out = [];
    for (let m = 15; m <= 1440; m += 15) out.push(m);
    return out;
  }, []);

  const mockSubjects = useMemo(() => {
    const s = new Set(mockTests.map((m) => m.subject_name).filter(Boolean));
    return ['All', ...Array.from(s)];
  }, [mockTests]);

  const mockCategories = useMemo(() => {
    const c = new Set(mockTests.map((m) => m.category).filter(Boolean));
    return ['All', ...Array.from(c)];
  }, [mockTests]);

  const filteredMocks = useMemo(() => {
    return mockTests.filter((m) => {
      if (exSubj !== 'All' && m.subject_name !== exSubj) return false;
      if (exCat !== 'All' && m.category !== exCat) return false;
      if (exSearch.trim() && !(m.mock_name || '').toLowerCase().includes(exSearch.trim().toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [mockTests, exSubj, exCat, exSearch]);

  useEffect(() => {
    if (!exMockId && filteredMocks.length > 0) {
      setExMockId(filteredMocks[0].mock_test_id);
    }
  }, [filteredMocks, exMockId]);

  const focusedSeg = segments[focusedSegIdx] || null;
  const revSubjId = focusedSeg?.question_config?.revision?.subject_id || 'all';
  const revCount = focusedSeg?.question_config?.revision?.count || 10;

  const { data: yesterdayWrongData } = useQuery({
    queryKey: ['yesterday-wrong', revSubjId, revCount],
    queryFn: () =>
      apiFetch(`/api/companion/yesterday-wrong?subject_id=${encodeURIComponent(revSubjId)}&limit=${revCount}`),
    enabled: Boolean(detailOnly && focusedSeg?.mode === 'mock'),
  });

  function loadBlockIntoEditor(blk, segIdx = 0, openDetail = false) {
    if (!blk) return;
    const defaultMock = '';
    setEditingId(blk.block_id);setRepeat({mode:'none',interval:1,end:'count',count:3});setSeriesScope('one');
    setEditingVersion(blk.version ?? null);
    setBlockTitle(blk.title || '');
    setBlockColor(blk.color || 'green');
    setStartMin(blk.start_minute);
    setEndMin(blk.end_minute);
    const segs = (blk.segments || []).map((s) => ({
      segment_id: s.segment_id || null,
      subject_id:s.subject_id, activity_type:s.activity_type, linked_mock_segment_id:s.linked_mock_segment_id, auto_link:s.auto_link, locked:s.locked,
      mode: s.mode || 'study',
      title: s.title || '',
      mock_test_id: s.mock_test_id || defaultMock,
      start_minute: s.start_minute,
      end_minute: s.end_minute,
      notes: s.notes || '',
      question_config: s.question_config || defaultQuestionConfig(s.mock_test_id || defaultMock),
    }));
    setSegments(
      segs.length
        ? segs
        : [
            {
              mode: 'study',
              title: blk.title || '',
              mock_test_id: defaultMock,
              start_minute: blk.start_minute,
              end_minute: blk.end_minute,
              notes: '',
              question_config: defaultQuestionConfig(defaultMock),
            },
          ]
    );
    setFocusedSegIdx(Math.min(segIdx, Math.max(0, segs.length - 1)));
    setDetailOnly(openDetail);
    setSaveErr('');
    setSaveMsg('');
  }

  function startNewBlock() {
    const defaultMock = '';
    setEditingId(null);
    setEditingVersion(null);setRepeat({mode:'none',interval:1,end:'count',count:3});setSeriesScope('one');
    setDetailOnly(false);
    setFocusedSegIdx(0);
    setBlockTitle('Focused Study Block');
    setBlockColor('green');
    setStartMin(540);
    setEndMin(660);
    setSegments([
      {
        mode: 'study',
        title: 'Study Session 1',
        mock_test_id: defaultMock,
        start_minute: 540,
        end_minute: 660,
        notes: '',
        question_config: defaultQuestionConfig(defaultMock),
      },
    ]);
    setSaveErr('');
    setSaveMsg('');
  }

  useEffect(() => {
    if (loadingBlocks) return;
    const loadKey = `${selectedIso}:${initialBlockId || 'auto'}`;
    if (loadedKeyRef.current === loadKey) return;
    loadedKeyRef.current = loadKey;

    if (editingId) {
      const found = dayBlocks.find((b) => b.block_id === editingId);
      if (found) {
        const target=embedded?.segmentId||searchParams.get('segment');
        const idx=target?found.segments.findIndex(s=>s.segment_id===target):focusedSegIdx;
        loadBlockIntoEditor(found, Math.max(0,idx), Boolean(target)||detailOnly);
        return;
      }
    }
    if(embedded?.newBlock){startNewBlock();if(embedded.start!=null){setStartMin(embedded.start);setEndMin(embedded.end);setSegments([{mode:'study',title:'Study',start_minute:embedded.start,end_minute:embedded.end,notes:'',question_config:null}]);}return;}
    if (dayBlocks.length > 0) {
      loadBlockIntoEditor(dayBlocks[0], 0, false);
    } else {
      startNewBlock();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayBlocks, loadingBlocks, selectedIso]);

  function changeDate(nextIso) {
    loadedKeyRef.current = '';
    setSelectedIso(nextIso);
    const d = parseIsoDate(nextIso);
    setMiniMonthDate(new Date(d.getFullYear(), d.getMonth(), 1));
    setEditingId(null);
    setEditingVersion(null);
    setSegments([]);
    setDetailOnly(false);
    setSearchParams({ date: nextIso });
  }

  function stepDay(delta) {
    const d = parseIsoDate(selectedIso);
    d.setDate(d.getDate() + delta);
    changeDate(toIsoDate(d));
  }

  function updateSegment(idx, patch) {
    setSegments((prev) => {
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

  function addSection() {
    const available=endMin-startMin;
    if(segments.length>=20||available<60+segments.length*15){setSaveErr('Not enough time inside this block for another 60-minute session. Adjust the block time above.');return;}
    const oldMinutes=available-60;
    const step=Math.floor(oldMinutes/segments.length/15)*15;
    if(step<15){setSaveErr('Not enough room for another session.');return;}
    let cursor=startMin;
    const copy=segments.map((seg,i)=>{const end=i===segments.length-1?endMin-60:cursor+step;const next={...seg,start_minute:cursor,end_minute:end};cursor=end;return next;});
    copy.push({mode:'study',title:'Section '+(copy.length+1),mock_test_id:'',start_minute:endMin-60,end_minute:endMin,notes:'',question_config:null});
    setSegments(copy);setSaveErr('');
  }

  function removeSection(idx) {
    setSegments((prev) => {
      if (prev.length <= 1) return prev;
      const copy = prev.filter((_, i) => i !== idx).map((s) => ({ ...s }));
      copy[0].start_minute = startMin;
      for (let i = 0; i < copy.length - 1; i++) {
        copy[i + 1].start_minute = copy[i].end_minute;
      }
      copy[copy.length - 1].end_minute = endMin;
      return copy;
    });
    if (focusedSegIdx >= segments.length - 1) {
      setFocusedSegIdx(Math.max(0, segments.length - 2));
    }
  }

  function addBatchToFocusedMock(batch) {
    if (!focusedSeg) return;
    const cfg = focusedSeg.question_config || defaultQuestionConfig(focusedSeg.mock_test_id);
    const nextCfg = { ...cfg, batches: [...(cfg.batches || []), batch] };
    updateSegment(focusedSegIdx, { question_config: nextCfg });
  }

  function removeBatchFromFocusedMock(batchId) {
    if (!focusedSeg) return;
    const cfg = focusedSeg.question_config || defaultQuestionConfig(focusedSeg.mock_test_id);
    const nextCfg = {
      ...cfg,
      batches: (cfg.batches || []).filter((b) => b.id !== batchId),
    };
    updateSegment(focusedSegIdx, { question_config: nextCfg });
  }

  function updateRevisionConfig(patch) {
    if (!focusedSeg) return;
    const cfg = focusedSeg.question_config || defaultQuestionConfig(focusedSeg.mock_test_id);
    const nextCfg = {
      ...cfg,
      revision: { ...(cfg.revision || { enabled: false, subject_id: 'all', count: 10 }), ...patch },
    };
    updateSegment(focusedSegIdx, { question_config: nextCfg });
  }

  async function handleSaveBlock(e,allowOverlap=false) {
    setSaveErr('');
    setSaveMsg('');
    setSaving(true);
    try {
      const cleanTitle = blockTitle.trim() || segments[0]?.title?.trim() || 'Study Block';
      const getMockName = (id) => mockTests.find((m) => m.mock_test_id === id)?.mock_name || 'Mock Test';
      const payloadSegs = segments.map((s, idx) => ({
        segment_id: s.segment_id || null,
        subject_id:s.subject_id, activity_type:s.activity_type, linked_mock_segment_id:s.linked_mock_segment_id, auto_link:s.auto_link,
        mode: s.mode,
        title:
          s.mode === 'mock'
            ? s.title?.trim() || getMockName(s.mock_test_id)
            : s.title?.trim() || `${cleanTitle} (Part ${idx + 1})`,
        start_minute: s.start_minute,
        end_minute: s.end_minute,
        mock_test_id: s.mode === 'mock' ? s.mock_test_id || null : null,
        notes: s.notes || '',
        question_config: s.mode === 'mock' ? s.question_config || null : null,
      }));

      const url = editingId ? `/api/companion/blocks/${editingId}` : `/api/companion/plans/${planId}/blocks`;
      const method = editingId ? 'PUT' : 'POST';
      const res = await apiFetch(url, {
        method,
        body: JSON.stringify({
          title: cleanTitle,
          block_date: selectedIso,
          start_minute: startMin,
          end_minute: endMin,
          color: blockColor,
          segments: payloadSegs,
          allow_overlap: allowOverlap,
          recurrence:!editingId&&repeat.mode!=='none'?repeat:null,series_scope:seriesScope,
          expected_version: editingId ? editingVersion : null,
        }),
      });
      await queryClient.invalidateQueries({ queryKey: ['companion-blocks', planId] });
      queryClient.invalidateQueries({queryKey:['companion-dashboard']});queryClient.invalidateQueries({queryKey:['companion-global']});
      if (res?.block_id) setEditingId(res.block_id);
      if (res?.version) setEditingVersion(res.version);
      if (Array.isArray(res?.segment_ids)) {
        setSegments((current) => current.map((segment, index) => ({
          ...segment, segment_id: res.segment_ids[index] || segment.segment_id || null,
        })));
      }
      setSaveMsg('Saved to calendar plan!');
    } catch (err) {
      if(err.status===409 && /^time conflict|^conflict with/i.test(err.message) && !allowOverlap && window.confirm(err.message+' Save overlapping blocks anyway?')){await handleSaveBlock(null,true);return;}
      setSaveErr(err.message || 'Could not save block.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteBlock() {
    if (!editingId) return;
    if(!window.confirm('Delete this block? Its previous history stays available.'))return;
    setSaving(true);
    try {
      await apiFetch(`/api/companion/blocks/${editingId}`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['companion-blocks', planId] });
      setEditingId(null);
    setEditingVersion(null);
      setSegments([]);
      setSaveMsg('Block deleted.');
    } catch (err) {
      setSaveErr(err.message || 'Could not delete block.');
    } finally {
      setSaving(false);
    }
  }

  // Mini month calendar days
  const miniCells = useMemo(() => {
    const yr = miniMonthDate.getFullYear();
    const mo = miniMonthDate.getMonth();
    const firstDow = new Date(yr, mo, 1).getDay();
    const start = new Date(yr, mo, 1 - firstDow);
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return {
        iso: toIsoDate(d),
        day: d.getDate(),
        inMonth: d.getMonth() === mo,
      };
    });
  }, [miniMonthDate]);

  const todayIso = toIsoDate(new Date());
  const parsedSel = parseIsoDate(selectedIso);
  const dateHeading = `${DAY_SHORT[parsedSel.getDay()]}, ${MON_NAMES[parsedSel.getMonth()].slice(0, 3)} ${parsedSel.getDate()}, ${parsedSel.getFullYear()}`;
  const totalBlockDur = Math.max(15, endMin - startMin);

  // Summary counts for focused mock segment
  const mockBatches = focusedSeg?.question_config?.batches || [];
  const revCfg = focusedSeg?.question_config?.revision || { enabled: false, subject_id: 'all', count: 10 };
  const totalComposedQs =
    mockBatches.reduce((acc, b) => acc + (Number(b.count) || 0), 0) +
    (revCfg.enabled ? Number(revCfg.count) || 0 : 0);

  return (
    <div className={"comp-theme-scope de-shell "+(embedded?"cp-embedded-editor":"")}>
      {/* Topbar (aligned with Calendar, no hamburger icon) */}
      <header className="gcal-topbar">
        <div className="gcal-top-left">
          <div className="gcal-brand-group">
            <button
              type="button"
              className="de-back-pill"
              onClick={() => navigate(`/companion/plan/${planId}`)}
            >
              <span className="de-back-badge">&#8962;</span>
              <span>Calendar</span>
            </button>
            <button
              type="button"
              className="de-back-pill"
              onClick={() => navigate('/companion')}
            >
              Plans
            </button>
          </div>

          <button type="button" className="gcal-pill-btn" onClick={() => changeDate(todayIso)}>
            Today
          </button>
          <button
            type="button"
            className="gcal-icon-circle de-chevron-btn"
            title="Previous Day"
            onClick={() => stepDay(-1)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z" />
            </svg>
          </button>
          <button
            type="button"
            className="gcal-icon-circle de-chevron-btn"
            title="Next Day"
            onClick={() => stepDay(1)}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z" />
            </svg>
          </button>
          <div className="gcal-date-label">{dateHeading}</div>
          {activePlan && <span className="gcal-plan-chip">{activePlan.title}</span>}
        </div>

        <div className="gcal-top-right">
          {editable && (
            <button type="button" className="comp-btn-primary" onClick={startNewBlock}>
              + New Study Block
            </button>
          )}
          <div className="de-avatar-ring" title={user?.name || user?.username || 'Profile'}>
            <div className="de-avatar-inner">
              {(user?.name || user?.username || 'U')[0].toUpperCase()}
            </div>
          </div>
        </div>
      </header>

      <div className="de-workspace">
        {/* LEFT: Mini Month Calendar (space below left empty) */}
        <aside className="gcal-left" style={{ width: 240, padding: '16px 14px' }}>
          <div className="gcal-mini-head" style={{ marginBottom: 8 }}>
            <span className="gcal-mini-title">
              {MON_NAMES[miniMonthDate.getMonth()]} {miniMonthDate.getFullYear()}
            </span>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className="gcal-mini-nav"
                onClick={() =>
                  setMiniMonthDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))
                }
              >
                &#8249;
              </button>
              <button
                type="button"
                className="gcal-mini-nav"
                onClick={() =>
                  setMiniMonthDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))
                }
              >
                &#8250;
              </button>
            </div>
          </div>
          <div className="gcal-mini-grid">
            {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((l, i) => (
              <div key={i} className="gcal-mini-dow">
                {l}
              </div>
            ))}
            {miniCells.map((c) => (
              <button
                key={c.iso}
                type="button"
                className={`gcal-mini-day${c.inMonth ? '' : ' other'}${c.iso === todayIso ? ' today' : ''}${
                  c.iso === selectedIso ? ' selected' : ''
                }`}
                onClick={() => changeDate(c.iso)}
              >
                {c.day}
              </button>
            ))}
          </div>
        </aside>

        <div className="day-editor-grid">
        {/* MIDDLE: Today's Blocks */}
        <section className="de-pane">
          <div className="de-pane-head">
            <div>
              <div className="de-pane-title">Today&apos;s Blocks</div>
              <div className="de-pane-sub">Click any block or inner section to edit it on the right</div>
            </div>
            <span style={{ fontSize: 12, fontFamily: 'monospace', color: 'var(--c-muted)' }}>
              {dayBlocks.length} block{dayBlocks.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="de-pane-body">
            {loadingBlocks ? (
              <div style={{ fontSize: 12.5, color: 'var(--c-muted)' }}>Loading blocks...</div>
            ) : dayBlocks.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--c-muted)' }}>
                No blocks scheduled for {selectedIso}. Click &ldquo;+ New Study Block&rdquo; to create one.
              </div>
            ) : (
              dayBlocks.map((blk) => {
                const isSelected = editingId === blk.block_id;
                return (
                  <div
                    key={blk.block_id}
                    className={`de-block-card${isSelected ? ' active' : ''}`}
                    onClick={() => loadBlockIntoEditor(blk, 0, false)}
                  >
                    <div className="de-block-card-head">
                      <span style={{ fontWeight: 700, fontSize: 13.5 }}>{blk.title}</span>
                      <span style={{ fontSize: 11.5, color: 'var(--c-muted)' }}>
                        {fmtMinute(blk.start_minute)} – {fmtMinute(blk.end_minute)}
                      </span>
                    </div>
                    {(blk.segments || []).map((seg, sIdx) => (
                      <div
                        key={seg.segment_id || sIdx}
                        className={`de-seg-row${seg.mode === 'mock' ? ' mock' : ''}${
                          isSelected && detailOnly && focusedSegIdx === sIdx ? ' active-seg' : ''
                        }`}
                        onClick={(e) => {
                          e.stopPropagation();
                          loadBlockIntoEditor(blk, sIdx, true);
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {seg.mode === 'mock' ? '📝 ' : '📖 '}
                            {seg.title}
                          </div>
                          <div style={{ fontSize: 10.5, color: 'var(--c-muted)' }}>
                            {fmtMinute(seg.start_minute)} – {fmtMinute(seg.end_minute)}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="de-detail-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            loadBlockIntoEditor(blk, sIdx, true);
                          }}
                        >
                          Detail
                        </button>
                      </div>
                    ))}
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* RIGHT: Edit Study Block OR Section Detail Mode */}
        <section className="de-pane">
          <div className="de-pane-head">
            <div>
              <div className="de-pane-title">
                {detailOnly && focusedSeg
                  ? `Configure ${focusedSeg.mode==="mock"?"Mock":"Activity"}`
                  : editingId
                    ? 'Edit Study Block'
                    : 'New Study Block'}
              </div>
              <div className="de-pane-sub">
                {detailOnly
                  ? `${blockTitle || 'Study Block'} • ${fmtMinute(focusedSeg?.start_minute || 0)} – ${fmtMinute(
                      focusedSeg?.end_minute || 0
                    )}`
                  : 'Add 1, 2, 3, 4+ contiguous time sections'}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {detailOnly && (
                <button type="button" className="gcal-pill-btn" onClick={() => setDetailOnly(false)}>
                  &larr; Full Block
                </button>
              )}
              <span className="gcal-plan-chip" style={{ fontFamily: 'monospace' }}>
                {Math.floor(totalBlockDur / 60)}h {String(totalBlockDur % 60).padStart(2, '0')}m
              </span>
            </div>
          </div>

          <div className="de-pane-body">
            {saveErr && <div className="comp-alert-err">{saveErr}</div>}
            {saveMsg && <div className="comp-alert-ok">{saveMsg}</div>}

            {!detailOnly ? (
              <>
                <div className="comp-row-2">
                  <div className="comp-field">
                    <label>Block Title</label>
                    <input
                      type="text"
                      disabled={!editable}
                      value={blockTitle}
                      onChange={(e) => setBlockTitle(e.target.value)}
                      placeholder="e.g. GS + Quantitative Mock"
                    />
                  </div>
                  <div className="comp-field">
                    <label>Color</label>
                    <select disabled={!editable} value={blockColor} onChange={(e) => setBlockColor(e.target.value)}>
                      <option value="green">Emerald Green</option>
                      <option value="blue">Ocean Blue</option>
                      <option value="purple">Indigo Purple</option>
                      <option value="amber">Amber Gold</option>
                    </select>
                  </div>
                </div>

                <div className="comp-row-2">
                  <div className="comp-field">
                    <label>Block Start Time</label>
                    <select
                      disabled={!editable}
                      value={startMin}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setStartMin(v);
                        const nextEnd = endMin <= v ? Math.min(1440, v + 60) : endMin;
                        if (nextEnd !== endMin) setEndMin(nextEnd);
                        setSegments((prev) => {
                          if (!prev.length) return prev;
                          const copy = prev.map((s) => ({ ...s }));
                          copy[0].start_minute = v;
                          if (copy[0].end_minute <= v) copy[0].end_minute = Math.min(nextEnd, v + 15);
                          copy[copy.length - 1].end_minute = nextEnd;
                          return copy;
                        });
                      }}
                    >
                      {timeOptionsStart.map((m) => (
                        <option key={m} value={m}>
                          {fmtMinute(m)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="comp-field">
                    <label>Block End Time</label>
                    <select
                      disabled={!editable}
                      value={endMin}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setEndMin(v);
                        if (segments.length) updateSegment(segments.length - 1, { end_minute: v });
                      }}
                    >
                      {timeOptionsEnd
                        .filter((m) => m > startMin)
                        .map((m) => (
                          <option key={m} value={m}>
                            {fmtMinute(m)}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                <div className="comp-row-2">
                  {!editingId?<><div className="comp-field"><label>Repeat</label><select value={repeat.mode} onChange={e=>setRepeat({...repeat,mode:e.target.value})}><option value="none">Does not repeat</option><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option></select></div>{repeat.mode!=='none'&&<div className="comp-field"><label>Occurrences</label><input type="number" min="2" max="366" value={repeat.count} onChange={e=>setRepeat({...repeat,count:+e.target.value})}/></div>}</>:dayBlocks.find(b=>b.block_id===editingId)?.series_id&&<div className="comp-field"><label>Apply to</label><select value={seriesScope} onChange={e=>setSeriesScope(e.target.value)}><option value="one">Only this block</option><option value="next">This and following</option><option value="all">All occurrences</option></select></div>}
                </div>
                {/* Block Timeline Preview */}
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--c-muted)', marginBottom: 4 }}>
                    BLOCK TIMELINE PREVIEW
                  </div>
                  <div className="de-timeline-bar">
                    {segments.map((s, idx) => {
                      const pct = (Math.max(15, s.end_minute - s.start_minute) / totalBlockDur) * 100;
                      return (
                        <div
                          key={idx}
                          className={`de-timeline-seg ${s.mode}`}
                          style={{ width: `${pct}%` }}
                          title={`${s.title} (${fmtMinute(s.start_minute)} – ${fmtMinute(s.end_minute)})`}
                        >
                          {s.title || `Section ${idx + 1}`}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="comp-split-head">
                  <span style={{ fontSize: 12.5, fontWeight: 700 }}>SECTIONS</span>
                  {editable && (
                    <button type="button" className="comp-split-toggle" onClick={addSection}>
                      + Add Section
                    </button>
                  )}
                </div>

                {segments.map((seg, idx) => (
                  <div key={idx} className="comp-sub-box">
                    <div className="comp-sub-box-head">
                      <span>Sub-Activity {idx + 1}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ color: 'var(--c-muted)' }}>
                          {fmtMinute(seg.start_minute)} – {fmtMinute(seg.end_minute)}
                        </span>
                        <button
                          type="button"
                          className="de-detail-btn"
                          onClick={() => {
                            setFocusedSegIdx(idx);
                            setDetailOnly(true);
                          }}
                        >
                          Detail
                        </button>
                        {editable && segments.length > 1 && (
                          <button
                            type="button"
                            className="comp-tile-icon-btn"
                            style={{ width: 22, height: 22, fontSize: 12 }}
                            onClick={() => removeSection(idx)}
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
                          onChange={(e) => {
                            const nextMode = e.target.value;
                            const mName = mockTests.find((m) => m.mock_test_id === seg.mock_test_id)?.mock_name;
                            updateSegment(idx, {
                              mode: nextMode,
                              title: nextMode === 'mock' && mName ? mName : seg.title,
                            });
                          }}
                        >
                          <option value="study">Study Mode</option>
                          <option value="mock">Mock Test (Exam)</option><option value="break">Break</option><option value="analysis">Analysis</option><option value="custom">Other activity</option>
                        </select>
                      </div>
                      {seg.mode !== 'mock' ? (
                        <div className="comp-field" style={{ marginBottom: 4 }}>
                          <label>Activity title</label>
                          <input
                            type="text"
                            disabled={!editable}
                            value={seg.title}
                            onChange={(e) => updateSegment(idx, { title: e.target.value })}
                          />
                        </div>
                      ) : (
                        <div className="comp-field" style={{ marginBottom: 4 }}>
                          <label>Existing mock (optional)</label>
                          <select
                            disabled={!editable}
                            value={seg.mock_test_id}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              const mName = mockTests.find((m) => m.mock_test_id === nextId)?.mock_name;
                              updateSegment(idx, {
                                mock_test_id: nextId,
                                question_config:nextId?defaultQuestionConfig(nextId):{batches:[]},
                                title: mName || seg.title,
                              });
                            }}
                          >
                            <option value="">Configure later</option>
                            {mockTests.map((m) => (
                              <option key={m.mock_test_id} value={m.mock_test_id}>
                                {m.mock_name}
                              </option>
                            ))}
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
                          onChange={(e) => updateSegment(idx, { start_minute: Number(e.target.value) })}
                        >
                          {timeOptionsStart
                            .filter((m) => m >= startMin && m < seg.end_minute)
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
                          disabled={!editable || idx === segments.length - 1}
                          value={seg.end_minute}
                          onChange={(e) => updateSegment(idx, { end_minute: Number(e.target.value) })}
                        >
                          {timeOptionsEnd
                            .filter((m) => m > seg.start_minute && m <= endMin)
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
                  <div className="comp-modal-actions" style={{ marginTop: 6 }}>
                    {editingId && (
                      <button type="button" className="comp-btn-danger" disabled={saving} onClick={handleDeleteBlock}>
                        Delete Block
                      </button>
                    )}
                    <button type="button" className="comp-btn-primary" disabled={saving} onClick={handleSaveBlock}>
                      {saving ? 'Saving...' : 'Save Block'}
                    </button>
                  </div>
                )}
              </>
            ) : focusedSeg && focusedSeg.mode !== 'mock' ? (
              /* STUDY DETAIL MODE */
              <div className="de-card">
                <div className="de-card-head">
                  <span className="de-card-title">{focusedSeg.mode==='analysis'?'Analysis session':focusedSeg.mode==='break'?'Break details':'Study session'}</span>
                  <span style={{ fontSize: 11.5, color: 'var(--c-muted)' }}>
                    {fmtMinute(focusedSeg.start_minute)} – {fmtMinute(focusedSeg.end_minute)}
                  </span>
                </div>
                <div className="comp-field">
                  <label>Topic / Heading</label>
                  <input
                    type="text"
                    disabled={!editable}
                    value={focusedSeg.title}
                    onChange={(e) => updateSegment(focusedSegIdx, { title: e.target.value })}
                  />
                </div>
                {focusedSeg.mode==='analysis'&&<div className="comp-field"><label>Linked Mock</label><select value={focusedSeg.linked_mock_segment_id||''} disabled={!editable} onChange={e=>updateSegment(focusedSegIdx,{linked_mock_segment_id:e.target.value||null,auto_link:!e.target.value})}><option value="">Suggested previous mock</option>{dayBlocks.flatMap(b=>b.segments.filter(s=>s.mode==='mock').map(s=><option key={s.segment_id} value={s.segment_id}>{s.title}</option>))}</select>{(()=>{const linked=dayBlocks.flatMap(b=>b.segments).find(x=>x.segment_id===focusedSeg.linked_mock_segment_id)||dayBlocks.find(b=>b.block_id===editingId)?.segments.slice(0,focusedSegIdx).reverse().find(x=>x.mode==='mock');const r=linked?.mock_run?.result;return r?<div className="cp-mock-result"><strong>{r.score}/{r.max_score??r.total*2} marks</strong><span>{r.attempted??r.correct+r.wrong}/{r.total} attempted · {r.accuracy}% accuracy</span><button type="button" onClick={()=>navigate('/analysis/'+linked.mock_run.attempt_id)}>View Result</button></div>:<small>No submitted mock linked yet.</small>;})()}</div>}
                <div className="comp-field">
                  <label>What You Are Studying (Notes &amp; Goals)</label>
                  <textarea
                    rows={5}
                    disabled={!editable}
                    style={{
                      width: '100%',
                      borderRadius: 10,
                      border: '1px solid var(--c-border-strong)',
                      background: 'var(--c-surface)',
                      color: 'var(--c-text)',
                      padding: 10,
                      fontSize: 13,
                    }}
                    placeholder="Write syllabus chapters, book pages, or revision checklist..."
                    value={focusedSeg.notes || ''}
                    onChange={(e) => updateSegment(focusedSegIdx, { notes: e.target.value })}
                  />
                </div>
                {editable && (
                  <div className="comp-modal-actions" style={{ marginTop: 4 }}>
                    <button type="button" className="comp-btn-primary" disabled={saving} onClick={handleSaveBlock}>
                      {saving ? 'Saving...' : 'Save Block'}
                    </button>
                  </div>
                )}
              </div>
            ) : focusedSeg ? (
              /* MOCK TEST 4-CARD DETAIL MODE */
              <>
                <div className="de-card">
                  <div className="comp-field" style={{marginBottom:0}}><label>Mock Test Title</label><input disabled={!editable} value={focusedSeg.title} onChange={e=>updateSegment(focusedSegIdx,{title:e.target.value})}/></div>
                </div>
                {/* Card 2: Selected Questions Summary (Share Bars) */}
                <div className="de-card">
                  <div className="de-card-head">
                    <span className="de-card-title">2. Selected Questions Summary</span>
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--c-accent-text)' }}>
                      {totalComposedQs} Total Qs
                    </span>
                  </div>
                  {totalComposedQs > 0 && (
                    <div className="de-share-bar">
                      {mockBatches.map((b, i) => (
                        <div
                          key={b.id}
                          style={{
                            width: `${((Number(b.count) || 0) / totalComposedQs) * 100}%`,
                            background: BATCH_COLORS[i % BATCH_COLORS.length],
                          }}
                          title={`${b.label}: ${b.count} Qs`}
                        />
                      ))}
                      {revCfg.enabled && (
                        <div
                          style={{
                            width: `${((Number(revCfg.count) || 0) / totalComposedQs) * 100}%`,
                            background: '#ef4444',
                          }}
                          title={`Revision (Yesterday's Wrong): ${revCfg.count} Qs`}
                        />
                      )}
                    </div>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {mockBatches.length === 0 && !revCfg.enabled && (
                      <div style={{ fontSize: 12, color: 'var(--c-muted)' }}>
                        No question batches attached yet. Add from Question Source below.
                      </div>
                    )}
                    {mockBatches.map((b, i) => (
                      <div key={b.id} className="de-batch-row">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <span
                            style={{
                              width: 9,
                              height: 9,
                              borderRadius: 99,
                              background: BATCH_COLORS[i % BATCH_COLORS.length],
                              flexShrink: 0,
                            }}
                          />
                          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {b.label}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                          <strong>{b.count} Qs</strong>
                          {editable && (
                            <button
                              type="button"
                              className="de-detail-btn"
                              onClick={() => removeBatchFromFocusedMock(b.id)}
                            >
                              &times;
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                    {revCfg.enabled && (
                      <div className="de-batch-row">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ width: 9, height: 9, borderRadius: 99, background: '#ef4444' }} />
                          <span>
                            Revision (Yesterday&apos;s Wrong):{' '}
                            {revCfg.subject_id === 'all'
                              ? 'All Subjects'
                              : subjects.find((s) => String(s.subjectId) === String(revCfg.subject_id))?.name ||
                                revCfg.subject_id}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <strong>{revCfg.count} Qs</strong>
                          {editable && (
                            <button
                              type="button"
                              className="de-detail-btn"
                              onClick={() => updateRevisionConfig({ enabled: false })}
                            >
                              &times;
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Card 3: Question Source */}
                <div className="de-card">
                  <div className="de-card-head">
                    <span className="de-card-title">3. Question Source</span>
                    <div className="de-tab-row">
                      <button
                        type="button"
                        className={`de-tab-btn${mockTab === 'existing' ? ' active' : ''}`}
                        onClick={() => setMockTab('existing')}
                      >
                        Existing Mock
                      </button>
                      <button
                        type="button"
                        className={`de-tab-btn${mockTab === 'bank' ? ' active' : ''}`}
                        onClick={() => setMockTab('bank')}
                      >
                        4-Tier Generator
                      </button>
                      <button
                        type="button"
                        className={`de-tab-btn${mockTab === 'bulk' ? ' active' : ''}`}
                        onClick={() => setMockTab('bulk')}
                      >
                        Bulk / Paste
                      </button>
                    </div>
                  </div>

                  {mockTab === 'existing' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div className="comp-row-2">
                        <div className="comp-field" style={{ marginBottom: 0 }}>
                          <label>Filter by Subject</label>
                          <select value={exSubj} onChange={(e) => setExSubj(e.target.value)}>
                            {mockSubjects.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="comp-field" style={{ marginBottom: 0 }}>
                          <label>Filter by Category</label>
                          <select value={exCat} onChange={(e) => setExCat(e.target.value)}>
                            {mockCategories.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="comp-field" style={{ marginBottom: 0 }}>
                        <label>Search Mock</label>
                        <input
                          type="text"
                          value={exSearch}
                          onChange={(e) => setExSearch(e.target.value)}
                          placeholder="Search mock tests..."
                        />
                      </div>
                      <div className="comp-field" style={{ marginBottom: 0 }}>
                        <label>Select Mock Test ({filteredMocks.length} matching)</label>
                        <select value={exMockId} onChange={(e) => setExMockId(e.target.value)}>
                          {filteredMocks.map((m) => (
                            <option key={m.mock_test_id} value={m.mock_test_id}>
                              {m.mock_name} ({m.total_questions} Qs)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10 }}>
                        <div className="comp-field" style={{ flex: 1, marginBottom: 0 }}>
                          <label>Number of questions</label>
                          <input
                            type="number"
                            min={1}
                            max={200}
                            value={exCount}
                            onChange={(e) => setExCount(Number(e.target.value))}
                          />
                        </div>
                        <button
                          type="button"
                          className="comp-btn-primary"
                          disabled={!editable || !exMockId}
                          onClick={() => {
                            const m = mockTests.find((x) => x.mock_test_id === exMockId);
                            addBatchToFocusedMock({
                              id: `b_${Date.now()}`,
                              kind: 'existing',
                              label: `Existing Mock: ${m?.mock_name || 'Mock Test'}`,
                              mock_test_id: exMockId,
                              count: Math.max(1, Number(exCount) || 25),
                            });
                          }}
                        >
                          + Attach {exCount} Qs
                        </button>
                      </div>
                    </div>
                  )}

                  {mockTab === 'bank' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div className="comp-row-2">
                        <div className="comp-field" style={{ marginBottom: 0 }}>
                          <label>Subject</label>
                          <select
                            value={tierSubj}
                            onChange={(e) => {
                              setTierSubj(e.target.value);
                              setTierSubSubj('');
                              setTierTopic('');
                              setTierSubTopic('');
                            }}
                          >
                            <option value="">Choose subject</option>
                            {subjects.map((s) => (
                              <option key={s.subjectId} value={s.subjectId}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="comp-field" style={{ marginBottom: 0 }}>
                          <label>Sub-Subject</label>
                          <select
                            disabled={!subSubjects.length}
                            value={tierSubSubj}
                            onChange={(e) => {
                              setTierSubSubj(e.target.value);
                              setTierTopic('');
                              setTierSubTopic('');
                            }}
                          >
                            <option value="">All Sub-Subjects</option>
                            {subSubjects.map((s) => (
                              <option key={s.subSubjectId} value={s.subSubjectId}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="comp-row-2">
                        <div className="comp-field" style={{ marginBottom: 0 }}>
                          <label>Topic</label>
                          <select
                            disabled={!topics.length}
                            value={tierTopic}
                            onChange={(e) => {
                              setTierTopic(e.target.value);
                              setTierSubTopic('');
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
                        <div className="comp-field" style={{ marginBottom: 0 }}>
                          <label>Sub-Topic</label>
                          <select
                            disabled={!subTopics.length}
                            value={tierSubTopic}
                            onChange={(e) => setTierSubTopic(e.target.value)}
                          >
                            <option value="">All Sub-Topics</option>
                            {subTopics.map((st) => (
                              <option key={st.subTopicId} value={st.subTopicId}>
                                {st.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <button
                          type="button"
                          className="de-tab-btn"
                          onClick={() => setShowMoreFilters((v) => !v)}
                        >
                          &#9881;&#65039; More Filters {showMoreFilters ? '▴' : '▾'}
                        </button>
                      </div>

                      {showMoreFilters && (
                        <div className="comp-row-2">
                          <div className="comp-field" style={{ marginBottom: 0 }}>
                            <label>Difficulty</label>
                            <select value={tierDiff} onChange={(e) => setTierDiff(e.target.value)}>
                              <option value="all">All Levels</option>
                              <option value="easy">Easy</option>
                              <option value="medium">Medium</option>
                              <option value="hard">Hard</option>
                            </select>
                          </div>
                          <div className="comp-field" style={{ marginBottom: 0 }}>
                            <label>My History</label>
                            <select value={tierHistory} onChange={(e) => setTierHistory(e.target.value)}>
                              <option value="all">All Questions</option>
                              <option value="unattempted">Unattempted Only</option>
                              <option value="incorrect">Previously Incorrect</option>
                            </select>
                          </div>
                        </div>
                      )}

                      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10 }}>
                        <div className="comp-field" style={{ flex: 1, marginBottom: 0 }}>
                          <label>Number of questions</label>
                          <input
                            type="number"
                            min={1}
                            max={200}
                            value={tierCount}
                            onChange={(e) => setTierCount(Number(e.target.value))}
                          />
                        </div>
                        <button
                          type="button"
                          className="comp-btn-primary"
                          disabled={!editable || !tierSubj}
                          onClick={() => {
                            const sName = subjects.find((s) => String(s.subjectId) === String(tierSubj))?.name || 'Subject';
                            const ssName = subSubjects.find((s) => String(s.subSubjectId) === String(tierSubSubj))?.name;
                            const tName = topics.find((t) => String(t.topicId) === String(tierTopic))?.name;
                            const stName = subTopics.find((st) => String(st.subTopicId) === String(tierSubTopic))?.name;
                            const path = [sName, ssName, tName, stName].filter(Boolean).join(' › ');
                            addBatchToFocusedMock({
                              id: `b_${Date.now()}`,
                              kind: '4tier',
                              label: `4-Tier: ${path}`,
                              subject_id: tierSubj,
                              sub_subject_id: tierSubSubj || null,
                              topic_id: tierTopic || null,
                              sub_topic_id: tierSubTopic || null,
                              difficulty: tierDiff,
                              history: tierHistory,
                              count: Math.max(1, Number(tierCount) || 15),
                            });
                          }}
                        >
                          + Add {tierCount} Qs
                        </button>
                      </div>
                    </div>
                  )}

                  {mockTab === 'bulk' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div className="comp-field" style={{ marginBottom: 0 }}>
                        <label>Paste Question JSON (one object or array)</label>
                        <textarea
                          rows={4}
                          value={bulkText}
                          onChange={(e) => setBulkText(e.target.value)}
                          style={{
                            width: '100%',
                            borderRadius: 10,
                            border: '1px solid var(--c-border-strong)',
                            background: 'var(--c-surface)',
                            color: 'var(--c-text)',
                            padding: 10,
                            fontSize: 12.5,
                          }}
                          placeholder='{"subject":"GS","sub_subject":"Polity", ...}'
                        />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10 }}>
                        <div className="comp-field" style={{ flex: 1, marginBottom: 0 }}>
                          <label>Max questions from batch</label>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={bulkCount}
                            onChange={(e) => setBulkCount(Number(e.target.value))}
                          />
                        </div>
                        <button
                          type="button"
                          className="comp-btn-primary"
                          disabled={!editable||!bulkText.trim()}
                          onClick={() => {
                            try {
                              const parsed=JSON.parse(bulkText);
                              const items=Array.isArray(parsed)?parsed:[parsed];
                              if(!items.length||items.length>400||items.some(q=>!q||typeof q!=='object'||!q.content_json?.text||!Array.isArray(q.options_json)||q.options_json.length!==4||!['a','b','c','d'].includes(q.correct_answer)))throw new Error('Use the approved standard question JSON with four options and a correct_answer.');
                              addBatchToFocusedMock({id:`b_${Date.now()}`,kind:'bulk',label:`Bulk / Paste Batch (${items.length})`,raw_text:bulkText.trim(),count:Math.min(items.length,Math.max(1,Number(bulkCount)||items.length))});
                              setBulkText('');setSaveErr('');
                            }catch(e){setSaveErr(e.message||'Invalid question JSON.');}
                          }}
                        >
                          + Add Batch
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Card 4: Revision Include (Yesterday's Wrong Questions) */}
                <div className="de-card">
                  <div className="de-card-head">
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 800, fontSize: 13 }}>
                      <input
                        type="checkbox"
                        disabled={!editable}
                        checked={Boolean(revCfg.enabled)}
                        onChange={(e) => updateRevisionConfig({ enabled: e.target.checked })}
                      />
                      4. Revision Include — Wrong Questions from Yesterday
                    </label>
                    {yesterdayWrongData && (
                      <span style={{ fontSize: 11.5, color: 'var(--c-muted)' }}>
                        {yesterdayWrongData.available_count} available
                      </span>
                    )}
                  </div>
                  {revCfg.enabled && (
                    <div className="comp-row-2">
                      <div className="comp-field" style={{ marginBottom: 0 }}>
                        <label>Subject (optional)</label>
                        <select
                          disabled={!editable}
                          value={revCfg.subject_id || 'all'}
                          onChange={(e) => updateRevisionConfig({ subject_id: e.target.value })}
                        >
                          <option value="all">All Subjects</option>
                          {subjects.map((s) => (
                            <option key={s.subjectId} value={String(s.subjectId)}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="comp-field" style={{ marginBottom: 0 }}>
                        <label>Number of Questions</label>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          disabled={!editable}
                          value={revCfg.count || 10}
                          onChange={(e) => updateRevisionConfig({ count: Math.max(1, Number(e.target.value) || 10) })}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="de-card">
                  <div className="de-card-head"><span className="de-card-title">Marking &amp; Timing</span></div>
                  <div className="comp-row-2">
                    {["positive","negative"].map((k,i)=><div className="comp-field" key={k}><label>{i?'Negative marks':'Marks per correct'}</label><input type="number" min="0" step=".25" disabled={!editable} value={focusedSeg.question_config?.[k]??(i ? 0.5 : 2)} onChange={e=>updateSegment(focusedSegIdx,{question_config:{...focusedSeg.question_config,[k]:e.target.value}})}/></div>)}
                  </div>
                  <div className="comp-row-2"><div className="comp-field"><label>Timing</label><select disabled={!editable} value={focusedSeg.question_config?.timing_mode||'per_question'} onChange={e=>updateSegment(focusedSegIdx,{question_config:{...focusedSeg.question_config,timing_mode:e.target.value}})}><option value="per_question">Per question</option><option value="total">Total time</option></select></div>
                  <div className="comp-field"><label>Minutes</label><input type="number" min=".1" step=".1" disabled={!editable} value={focusedSeg.question_config?.timing_mode==='total'?(focusedSeg.question_config?.total_minutes??30):(focusedSeg.question_config?.minutes_per_question??1)} onChange={e=>updateSegment(focusedSegIdx,{question_config:{...focusedSeg.question_config,[focusedSeg.question_config?.timing_mode==='total'?'total_minutes':'minutes_per_question']:e.target.value}})}/></div></div>
                  {[['group','Group by batch'],['shuffle','Shuffle questions'],['options','Shuffle options'],['fresh','Fresh questions only']].map(([k,label])=><label key={k} style={{display:'flex',gap:8,fontSize:12,margin:5}}><input type="checkbox" disabled={!editable} checked={Boolean(focusedSeg.question_config?.[k])} onChange={e=>updateSegment(focusedSegIdx,{question_config:{...focusedSeg.question_config,[k]:e.target.checked}})}/>{label}</label>)}
                </div>
                {editable && (
                  <div className="comp-modal-actions" style={{ marginTop: 6 }}>
                    <button type="button" className="comp-btn-primary" disabled={saving} onClick={handleSaveBlock}>
                      {saving ? 'Saving...' : 'Save Block'}
                    </button>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </section>
        </div>
      </div>
    </div>
  );
}
