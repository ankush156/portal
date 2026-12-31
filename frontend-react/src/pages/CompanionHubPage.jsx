import { tabStore, preferences } from '../lib/accountStorage';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import '../styles/companion.css';
import {dayIso,invalidateCompanion} from '../components/CompanionActivityDetails';
import {V16GlobalCard,V16PlanCard,V16HomeDay} from '../components/CompanionV16Home';

const TILE_COLORS = ['#10b981', '#3b82f6', '#8b5cf6', '#f59e0b'];

export function CompanionHubPage() {
  const { inviteCode } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [day,setDay]=useState(()=>{
    try {
      const saved=tabStore.getItem('companion.home.day.v1')
      if(saved && /^\d{4}-\d{2}-\d{2}$/.test(saved) && Number.isFinite(Date.parse(saved)))return saved
    }catch{}
    return dayIso()
  });
  const [now,setNow]=useState(new Date());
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
    queryFn: ({queryKey}) => apiFetch(`/api/companion/dashboard?day=${day}`, {}, queryClient.getQueryData(queryKey)),
    staleTime: 15_000, refetchInterval:30_000, refetchOnWindowFocus:true, refetchOnReconnect:true,
  });
  const plans = plansData?.plans || [];
  const dayBlocks=plansData?.blocks||[];
  useEffect(()=>{const t=setInterval(()=>setNow(new Date()),15000);return()=>clearInterval(t);},[]);
  function changeDay(delta){const d=new Date(day+'T12:00:00');d.setDate(d.getDate()+delta);setDay(dayIso(d));}
  async function togglePin(e,p){e.stopPropagation();try{await apiFetch(`/api/companion/plans/${p.plan_id}/preferences`,{method:'PATCH',body:JSON.stringify({pinned:!p.pinned_at})});invalidateCompanion(queryClient);}catch(err){alert(err.message);}}


  // Handle /companion/join/:inviteCode
  useEffect(() => {
    if (!inviteCode) return;
    apiFetch(`/api/companion/join/${encodeURIComponent(inviteCode)}`, { method: 'POST' })
      .then((res) => {
        invalidateCompanion(queryClient);
        if (res.plan?.plan_id) {
          preferences.setItem('companion_last_plan', res.plan.plan_id);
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
      const saved = preferences.getItem('companion_last_plan');
      const targetId = plans.find(p => p.plan_id === saved)?.plan_id || plans[0].plan_id;
      preferences.setItem('companion_last_plan', targetId);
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
    preferences.setItem('companion_last_plan', planId);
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
      if (preferences.getItem('companion_last_plan') === plan.plan_id) {
        preferences.removeItem('companion_last_plan');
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

  const filteredPlans = [...plans].sort((a,b)=>Number(Boolean(b.pinned_at))-Number(Boolean(a.pinned_at))||(a.pinned_at&&b.pinned_at?Date.parse(b.pinned_at)-Date.parse(a.pinned_at):0)).filter((p) => {
    if (filterTab === 'owned' && p.my_role !== 'owner') return false;
    if (filterTab === 'shared' && p.my_role === 'owner') return false;
    if (search.trim() && !p.title.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  return (
    <div className="comp-theme-scope comp-hub-main">
      <div className="comp-hub-shell">
        <section className="comp-top-card cp-home-header">
          <div className="comp-header-row">
            <div className="comp-header-title">
              <h1>Companion</h1>
              <p>Click any study plan to open its calendar, or create a new plan with friends.</p>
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

        <div className="cp-home-workspace"><div className="cp-home-left"><V16GlobalCard plans={plans} loading={isLoading} onOpen={()=>navigate('/companion/global')}/><section className="cp-home-plans"><div className="cp-home-section-head"><h2>My Plans</h2><small>{filteredPlans.length} of {plans.length} plans</small></div>{dashboardError&&<div role="alert" className="comp-alert err">{dashboardError.message}</div>}{isLoading?<div className="comp-top-card">Loading your study plans...</div>:filteredPlans.length?<div className="comp-plans-grid">{filteredPlans.map(p=><V16PlanCard key={p.plan_id} plan={p} accent={TILE_COLORS[Math.max(0,plans.findIndex(x=>x.plan_id===p.plan_id))%TILE_COLORS.length]} open={()=>openPlan(p.plan_id)} edit={()=>navigate(`/companion/plan/${encodeURIComponent(p.plan_id)}/day`)} share={()=>{setShareMsg({text:'',type:''});setInviteIdent('');setSharePlan(p)}} rename={e=>handleRenamePlan(e,p)} remove={e=>handleDeletePlan(e,p)} pin={e=>togglePin(e,p)} analytics={()=>navigate(`/companion/analytics?plan=${encodeURIComponent(p.plan_id)}${p.week_start&&p.week_end?'&start='+p.week_start+'&end='+p.week_end:''}`)}/>)}</div>:<div className="cp-home-empty"><strong>{plans.length?'No matching study plans':'No study plans yet'}</strong><p>{plans.length?'Try another search or plan filter.':'Create a plan to start organizing your study time.'}</p>{!plans.length&&<button className="comp-add-btn" onClick={()=>{setNewPlanTitle('');setNewPlanInviteRole('viewer');setPlanErr('');setNewPlanOpen(true)}}>+ Create New Plan</button>}</div>}</section></div><V16HomeDay blocks={dayBlocks} plans={plans} date={day} loading={isLoading} now={now} setDate={setDay} format={plansData?.preferences?.calendar_settings?.format}/></div>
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
                  aria-label="Invite role" value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                >
                  {sharePlan.my_role === 'owner' && <option value="admin">Admin</option>}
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
                  {m.role === 'owner' || (m.role === 'admin' && sharePlan.my_role !== 'owner') ? (
                    <span className="comp-role-badge">{m.role === 'admin' ? 'Admin' : 'Owner'}</span>
                  ) : (
                    <select
                      className="comp-collab-select"
                      aria-label={`Role for ${m.name || m.username}`} value={m.role}
                      onChange={(e) => handleRoleChange(m.user_id, e.target.value)}
                    >
                      {sharePlan.my_role === 'owner' && <option value="admin">Admin</option>}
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
