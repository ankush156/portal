import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import '../styles/companion.css';
import { CompanionDayStrip,dayIso,localClock,invalidateCompanion } from '../components/CompanionActivityDetails';

const TILE_COLORS = ['#10b981', '#3b82f6', '#8b5cf6', '#f59e0b'];

export function CompanionHubPage() {
  const { inviteCode } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [day,setDay]=useState(dayIso());
  const [now,setNow]=useState(new Date());
  const [todayJump,setTodayJump]=useState(0);
  const dayScroll=useRef(null);
  const autoScrolled=useRef('');
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState('all');

  const [newPlanOpen, setNewPlanOpen] = useState(false);
  const [newPlanTitle, setNewPlanTitle] = useState('');
  const [newPlanInviteRole, setNewPlanInviteRole] = useState('viewer');
  const [creatingPlan, setCreatingPlan] = useState(false);
  const [planErr, setPlanErr] = useState('');

  const [sharePlan, setSharePlan] = useState(null);
  const [inviteIdent, setInviteIdent] = useState('');
  const [inviteRole, setInviteRole] = useState('editor');
  const [shareMsg, setShareMsg] = useState({ text: '', type: '' });
  const [copiedLink, setCopiedLink] = useState(false);

  const { data: plansData, isLoading, error: dashboardError } = useQuery({
    queryKey: ['companion-dashboard',day],
    queryFn: () => apiFetch(`/api/companion/dashboard?day=${day}`),
    staleTime: 15_000,refetchInterval:30_000,
  });
  const plans = plansData?.plans || [];
  const dayBlocks=plansData?.blocks||[];
  useEffect(()=>{const t=setInterval(()=>setNow(new Date()),30000);return()=>clearInterval(t);},[]);
  useEffect(()=>{
    const scroll=dayScroll.current;
    if(!scroll||!plansData||isLoading)return;
    const key=day+':'+todayJump;
    if(autoScrolled.current===key)return;
    autoScrolled.current=key;
    if(day!==dayIso()){scroll.scrollTop=0;return;}
    const clock=localClock(Intl.DateTimeFormat().resolvedOptions().timeZone,now);
    const active=dayBlocks.find(b=>b.start_minute<=clock.minute&&b.end_minute>clock.minute)||dayBlocks.find(b=>b.start_minute>=clock.minute);
    if(active){
      const node=scroll.querySelector(`[data-block-id="${active.block_id}"]`);
      if(node)scroll.scrollTop=scroll.scrollTop+node.getBoundingClientRect().top-scroll.getBoundingClientRect().top-4;
    }
  },[day,plansData,isLoading,todayJump]);
  function changeDay(delta){const d=new Date(day+'T12:00:00');d.setDate(d.getDate()+delta);setDay(dayIso(d));}
  async function togglePin(e,p){e.stopPropagation();try{await apiFetch(`/api/companion/plans/${p.plan_id}/preferences`,{method:'PATCH',body:JSON.stringify({pinned:!p.pinned_at})});invalidateCompanion(queryClient);}catch(err){alert(err.message);}}


  // Handle /companion/join/:inviteCode
  useEffect(() => {
    if (!inviteCode) return;
    apiFetch(`/api/companion/join/${encodeURIComponent(inviteCode)}`, { method: 'POST' })
      .then((res) => {
        invalidateCompanion(queryClient);
        if (res.plan?.plan_id) {
          localStorage.setItem('companion_last_plan', res.plan.plan_id);
          navigate(`/companion/plan/${encodeURIComponent(res.plan.plan_id)}`, { replace: true });
        } else {
          navigate('/companion', { replace: true });
        }
      })
      .catch(() => {
        navigate('/companion', { replace: true });
      });
  }, [inviteCode, navigate, queryClient]);

  // Handle /companion?last=1 (fallback when quick-jump clicked before any plan was cached)
  useEffect(() => {
    if (searchParams.get('last') === '1' && plans.length > 0) {
      const targetId = localStorage.getItem('companion_last_plan') || plans[0].plan_id;
      localStorage.setItem('companion_last_plan', targetId);
      navigate(`/companion/plan/${encodeURIComponent(targetId)}`, { replace: true });
    }
  }, [searchParams, plans, navigate]);

  const { data: membersData, refetch: refetchMembers } = useQuery({
    queryKey: ['companion-members', sharePlan?.plan_id],
    queryFn: () => apiFetch(`/api/companion/plans/${sharePlan.plan_id}/members`),
    enabled: Boolean(sharePlan?.plan_id),
    staleTime: 5 * 60_000,
  });

  function openPlan(planId) {
    localStorage.setItem('companion_last_plan', planId);
    navigate(`/companion/plan/${encodeURIComponent(planId)}`);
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
      await invalidateCompanion(queryClient);
      setNewPlanOpen(false);
      if (res.plan?.plan_id) {
        openPlan(res.plan.plan_id);
      }
    } catch (err) {
      setPlanErr(err.message || 'Could not create study plan.');
    } finally {
      setCreatingPlan(false);
    }
  }

  async function handleRenamePlan(e, plan) {
    e.stopPropagation();
    const nextTitle = window.prompt('Rename study plan:', plan.title);
    if (!nextTitle || !nextTitle.trim() || nextTitle.trim() === plan.title) return;
    try {
      await apiFetch(`/api/companion/plans/${plan.plan_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: nextTitle.trim() }),
      });
      invalidateCompanion(queryClient);
    } catch (err) {
      alert(err.message || 'Could not rename plan.');
    }
  }

  async function handleDeletePlan(e, plan) {
    e.stopPropagation();
    if (!window.confirm(`Delete "${plan.title}" and all its study blocks?`)) return;
    try {
      await apiFetch(`/api/companion/plans/${plan.plan_id}`, { method: 'DELETE' });
      if (localStorage.getItem('companion_last_plan') === plan.plan_id) {
        localStorage.removeItem('companion_last_plan');
      }
      invalidateCompanion(queryClient);
    } catch (err) {
      alert(err.message || 'Could not delete plan.');
    }
  }

  async function handleInvite(e) {
    e.preventDefault();
    setShareMsg({ text: '', type: '' });
    if (!inviteIdent.trim() || !sharePlan) return;
    try {
      await apiFetch(`/api/companion/plans/${sharePlan.plan_id}/members`, {
        method: 'POST',
        body: JSON.stringify({ identifier: inviteIdent.trim(), role: inviteRole }),
      });
      setInviteIdent('');
      setShareMsg({ text: 'Collaborator added!', type: 'ok' });
      refetchMembers();
      invalidateCompanion(queryClient);
      queryClient.invalidateQueries({ queryKey: ['companion-members', sharePlan.plan_id] });
    } catch (err) {
      setShareMsg({ text: err.message || 'Could not invite user.', type: 'err' });
    }
  }

  async function handleRoleChange(memberUserId, val) {
    if (!sharePlan) return;
    setShareMsg({ text: '', type: '' });
    try {
      if (val === 'remove') {
        await apiFetch(`/api/companion/plans/${sharePlan.plan_id}/members/${memberUserId}`, {
          method: 'DELETE',
        });
      } else {
        await apiFetch(`/api/companion/plans/${sharePlan.plan_id}/members/${memberUserId}`, {
          method: 'PATCH',
          body: JSON.stringify({ role: val }),
        });
      }
      refetchMembers();
      invalidateCompanion(queryClient);
      queryClient.invalidateQueries({ queryKey: ['companion-members', sharePlan.plan_id] });
    } catch (err) {
      setShareMsg({ text: err.message || 'Could not update role.', type: 'err' });
    }
  }

  async function handleInviteLinkRoleChange(nextRole) {
    if (!sharePlan) return;
    try {
      await apiFetch(`/api/companion/plans/${sharePlan.plan_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ invite_role: nextRole }),
      });
      refetchMembers();
      invalidateCompanion(queryClient);
      queryClient.invalidateQueries({ queryKey: ['companion-members', sharePlan.plan_id] });
    } catch (_) {}
  }

  function copyInviteUrl() {
    const code = membersData?.invite_code || sharePlan?.invite_code;
    if (!code) return;
    const url = `${window.location.origin}/companion/join/${code}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  }

  const ownedCount = plans.filter((p) => p.my_role === 'owner').length;
  const sharedCount = plans.filter((p) => p.my_role !== 'owner').length;

  const filteredPlans = [...plans].sort((a,b)=>Number(Boolean(b.pinned_at))-Number(Boolean(a.pinned_at))).filter((p) => {
    if (filterTab === 'owned' && p.my_role !== 'owner') return false;
    if (filterTab === 'shared' && p.my_role === 'owner') return false;
    if (search.trim() && !p.title.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  return (
    <div className="comp-theme-scope comp-hub-main">
      <div className="comp-hub-shell">
        <section className="comp-top-card">
          <div className="comp-header-row">
            <div className="comp-header-title">
              <h1>Companion</h1>
              <p>Click any study plan tile to open its calendar workspace, or create a new plan with friends</p>
            </div>
            <div className="comp-header-actions">
              <div className="comp-search-box">
                <span className="comp-search-icon">&#128269;</span>
                <input
                  type="text"
                  placeholder="Search study plans..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="comp-add-btn"
                onClick={() => {
                  setNewPlanTitle('');
                  setNewPlanInviteRole('viewer');
                  setPlanErr('');
                  setNewPlanOpen(true);
                }}
              >
                + Create New Plan
              </button>
            </div>
          </div>

          <div className="comp-filter-tabs">
            <button
              type="button"
              className={`comp-cat-tab${filterTab === 'all' ? ' active' : ''}`}
              onClick={() => setFilterTab('all')}
            >
              All Plans ({plans.length})
            </button>
            <button
              type="button"
              className={`comp-cat-tab${filterTab === 'owned' ? ' active' : ''}`}
              onClick={() => setFilterTab('owned')}
            >
              Owned by Me ({ownedCount})
            </button>
            <button
              type="button"
              className={`comp-cat-tab${filterTab === 'shared' ? ' active' : ''}`}
              onClick={() => setFilterTab('shared')}
            >
              Shared with Me ({sharedCount})
            </button>
          </div>
        </section>

        <div className="cp-hub-layout">
        <div className="cp-hub-plans">
          <section className="cp-global-hero">
            <div><small>YOUR STUDY WORKSPACE</small><h2>Global Calendar</h2><p>All plans, one schedule.</p></div>
            <button className="cp-primary" onClick={()=>navigate('/companion/global')}>Open Calendar →</button>
          </section>
          <div className="cp-my-plans-heading"><h2>My Plans</h2><small>{filteredPlans.length} plans</small></div>
          {dashboardError&&<div role="alert" className="comp-alert err">{dashboardError.message}</div>}
        {isLoading ? (
          <div className="comp-top-card">Loading your study plans...</div>
        ) : (
          <div className="comp-plans-grid">
            {filteredPlans.map((p, idx) => {
              const roleLabel =
                p.my_role === 'owner' ? 'Owner' : p.my_role === 'admin' ? 'Admin' : p.my_role === 'editor' ? 'Can Edit' : 'View Only';
              const roleCls = p.my_role === 'owner' ? '' : p.my_role;
              const accent = TILE_COLORS[idx % TILE_COLORS.length];
              const count = p.block_count ?? 0;

              return (
                <article
                  key={p.plan_id}
                  className="comp-plan-tile"
                  style={{ '--tile-accent': accent }}
                  onClick={() => openPlan(p.plan_id)}
                >
                  <div>
                    <div className="comp-tile-top">
                      <span className={`comp-role-badge ${roleCls}`}>{roleLabel}</span>
                      <button type="button" className="comp-tile-icon-btn" title={p.pinned_at?"Unpin plan":"Pin plan"} onClick={e=>togglePin(e,p)}>{p.pinned_at?"★":"☆"}</button>
                      {p.my_role === 'owner' && (
                        <div className="comp-tile-actions">
                          <button
                            type="button"
                            className="comp-tile-icon-btn"
                            title="Share & Permissions"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShareMsg({ text: '', type: '' });
                              setInviteIdent('');
                              setSharePlan(p);
                            }}
                          >
                            &#128101;
                          </button>
                          <button
                            type="button"
                            className="comp-tile-icon-btn"
                            title="Rename Plan"
                            onClick={(e) => handleRenamePlan(e, p)}
                          >
                            &#9998;
                          </button>
                          <button
                            type="button"
                            className="comp-tile-icon-btn danger"
                            title="Delete Plan"
                            onClick={(e) => handleDeletePlan(e, p)}
                          >
                            &#128465;
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="comp-tile-title">{p.title}</div>
                    <div className="comp-tile-sub">
                      {(p.members || []).length} member{(p.members || []).length === 1 ? '' : 's'} • {count} scheduled block
                      {count === 1 ? '' : 's'}
                    </div>
                    <div className="cp-week-progress"><div><span>{p.week_summary?.complete||0}/{p.week_summary?.due||0} activities complete</span><strong>{p.week_summary?.percent||0}%</strong></div><div className="cp-progress-line"><i style={{width:`${p.week_summary?.percent||0}%`}}/></div><small>{Math.round((p.week_summary?.actual||0)/60*10)/10}h studied · {Math.round((p.week_summary?.planned||0)/60*10)/10}h planned</small></div>
                  </div>

                  <div className="comp-tile-bottom">
                    <div
                      className="comp-avatar-stack"
                      title={(p.members || []).map((m) => m.name || m.username).join(', ')}
                    >
                      {(p.members || []).slice(0, 4).map((m, mIdx) => (
                        <div
                          key={m.user_id}
                          className="comp-mini-av"
                          style={{ background: TILE_COLORS[mIdx % TILE_COLORS.length] }}
                        >
                          {m.avatar_url ? (
                            <img src={m.avatar_url} alt={m.name || m.username} />
                          ) : (
                            (m.name || m.username || 'U')[0].toUpperCase()
                          )}
                        </div>
                      ))}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <button
                        type="button"
                        className="comp-tile-icon-btn"
                        style={{
                          width: 'auto',
                          padding: '5px 10px',
                          borderRadius: 99,
                          fontSize: 12,
                          fontWeight: 700,
                          color: 'var(--c-text)',
                          background: 'var(--c-surface-2)',
                          border: '1px solid var(--c-border-strong)',
                        }}
                        title="Open Single-Day Plan Editor"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/companion/plan/${p.plan_id}/day`);
                        }}
                      >
                        &#9998; Edit
                      </button>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--c-accent-text)' }}>
                        Open Calendar &#8594;
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}

            <button
              type="button"
              className="comp-plan-tile-new"
              onClick={() => {
                setNewPlanTitle('');
                setNewPlanInviteRole('viewer');
                setPlanErr('');
                setNewPlanOpen(true);
              }}
            >
              <span style={{ fontSize: 28, lineHeight: 1 }}>+</span>
              <span style={{ fontWeight: 700, fontSize: 14 }}>Create New Plan</span>
              <span style={{ fontSize: 12 }}>Co-plan with a friend</span>
            </button>
          </div>
        )}
        </div>
        <aside className="cp-today-panel">
          <header><div><h2>{day===dayIso()?"Today's Plan":"Daily Plan"}</h2><small>{new Date(day+'T12:00:00').toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',year:'numeric'})}</small></div><div className="cp-day-nav"><button aria-label="Previous day" onClick={()=>changeDay(-1)}>‹</button><button onClick={()=>{setDay(dayIso());setTodayJump(x=>x+1);}}>Today</button><button aria-label="Next day" onClick={()=>changeDay(1)}>›</button></div></header>
          <div className="cp-today-scroll" ref={dayScroll}>{isLoading?<div className="cp-empty">Loading schedule…</div>:<CompanionDayStrip key={day} blocks={dayBlocks} now={now}/>}<div className="cp-scroll-spacer"/></div>
        </aside>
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
              {planErr && <div className="comp-alert err">{planErr}</div>}
              <div className="comp-field">
                <label htmlFor="hub-new-plan-title">Plan Title</label>
                <input
                  id="hub-new-plan-title"
                  type="text"
                  required
                  placeholder="e.g. SSC CGL Next Week Sprint"
                  value={newPlanTitle}
                  onChange={(e) => setNewPlanTitle(e.target.value)}
                />
              </div>
              <div className="comp-field">
                <label htmlFor="hub-new-plan-role">Default Invite Link Permission</label>
                <select
                  id="hub-new-plan-role"
                  value={newPlanInviteRole}
                  onChange={(e) => setNewPlanInviteRole(e.target.value)}
                >
                  <option value="viewer">View Only</option>
                  <option value="editor">Can Edit</option>
                </select>
              </div>
              <div className="comp-modal-actions">
                <button type="submit" className="comp-btn-primary" disabled={creatingPlan}>
                  {creatingPlan ? 'Creating...' : 'Create Plan & Open Calendar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Share & Permissions Modal */}
      {sharePlan && (
        <div className="comp-modal-backdrop" onClick={() => setSharePlan(null)}>
          <div className="comp-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="comp-modal-head">
              <div className="comp-modal-title">Share &amp; Permissions — {sharePlan.title}</div>
              <button type="button" className="comp-close-x" onClick={() => setSharePlan(null)}>
                &times;
              </button>
            </div>

            {shareMsg.text && <div className={`comp-alert ${shareMsg.type}`}>{shareMsg.text}</div>}

            <form className="comp-field" onSubmit={handleInvite}>
              <label htmlFor="hub-share-invite">Invite friend by @username or email</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="hub-share-invite"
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

            <div>
              {(membersData?.members || sharePlan.members || []).map((m) => (
                <div key={m.user_id} className="comp-collab-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <div
                      className="comp-mini-av"
                      style={{ width: 32, height: 32, background: '#10b981', marginLeft: 0 }}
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
                      onChange={(e) => handleRoleChange(m.user_id, e.target.value)}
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
                  value={membersData?.invite_role || sharePlan.invite_role || 'viewer'}
                  onChange={(e) => handleInviteLinkRoleChange(e.target.value)}
                >
                  <option value="viewer">View Only</option>
                  <option value="editor">Can Edit</option>
                </select>
              </div>
              <button type="button" className="gcal-pill-btn" onClick={copyInviteUrl}>
                {copiedLink ? 'Copied!' : 'Copy Invite Link'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
