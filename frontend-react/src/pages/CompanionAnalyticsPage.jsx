import * as j from 'react/jsx-runtime'
import {useState} from 'react';
import {useNavigate,useSearchParams} from 'react-router-dom';
import {useQuery} from '@tanstack/react-query';
import {apiFetch} from '../lib/api';
import {dayIso} from '../components/CompanionActivityDetails';
import {V16Meter} from '../components/CompanionV16Home';
import '../styles/companion.css';
import '../styles/companion-v16-analytics.css';
const dateObj=s=>new Date(s+'T12:00:00');
function shift(s,n){const d=dateObj(s);d.setDate(d.getDate()+n);return dayIso(d)}
function mins(m){m=Math.max(0,Math.round(Number(m)||0));const h=Math.floor(m/60);return h?h+'h'+(m%60?' '+m%60+'m':''):m+'m'}
function rangeLabel(a,b){const fmt=d=>dateObj(d).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});return fmt(a)+' – '+fmt(b)}
function valid(a,b){return /^\d{4}-\d{2}-\d{2}$/.test(a)&&/^\d{4}-\d{2}-\d{2}$/.test(b)&&!isNaN(+dateObj(a))&&!isNaN(+dateObj(b))&&a<=b&&b<=shift(a,365)}
function CPAnalyticsContent({
  data: d
}) {
  const H = j.jsx,
    J = j.jsxs,
    v = (d.scores || []).filter(q => Number.isFinite(q.score)),
    avg = v.length ? Math.round(v.reduce((sum, x) => sum + x.score, 0) / v.length) : null,
    recent = [...v].sort((a, b) => (a.finished || 0) - (b.finished || 0)).slice(-5).map(q => q.score).join(" → "),
    maxMinutes = Math.max(1, ...d.days.map(x => Math.max(x.plan, x.actual)));
  const metric = (title, value) => J("article", {
    className: "cp-v10-metric",
    children: [H("span", {
      children: title
    }), H("strong", {
      children: value
    })]
  }, title);
  const rows = (title, items, empty = "No data recorded for this range.") => J("article", {
    className: "cp-v10-data-card",
    children: [H("h2", {
      children: title
    }), !items.length && H("p", {
      className: "cp-v10-empty",
      children: empty
    }), ...items.map(([label, value, pct]) => J("div", {
      className: "cp-v10-data-row",
      children: [J("div", {
        className: "cp-v10-data-line",
        children: [H("span", {
          children: label
        }), H("strong", {
          children: value
        })]
      }), pct != null && H(V16Meter, {
        value: pct
      })]
    }, label))]
  });
  const subjects = Object.entries(d.subjects || {}).sort((a, b) => b[1] - a[1]).map(([subject, min]) => {
    const pct = d.actual ? Math.round(100 * min / d.actual) : 0;
    return [subject, mins(min) + " (" + pct + "%)", pct];
  });
  const bars = day => J("div", {
    className: "cp-v10-chart-day",
    title: day.d + " · Planned " + mins(day.plan) + " · Recorded " + mins(day.actual),
    children: [J("div", {
      className: "cp-v10-chart-bars",
      children: [["planned", day.plan], ["recorded", day.actual]].map(([kind, minutes]) => H("i", {
        className: "cp-v10-bar " + kind,
        style: {
          height: Math.max(0, minutes / maxMinutes) * 100 + "%"
        },
        children: H("em", {
          children: mins(minutes)
        })
      }, kind))
    }), H("span", {
      className: "cp-v10-date",
      children: dateObj(day.d).toLocaleDateString("en", {
        month: "short",
        day: "numeric"
      })
    })]
  }, day.d);
  return J(j.Fragment, {
    children: [H("section", {
      className: "an-stats cp-v10-metrics",
      children: [["Due completed", d.complete + " of " + d.due], ["Completion", d.percent + "%"], ["Planned study time", mins(d.planned)], ["Recorded study time", mins(d.actual)], ["Mocks taken", d.mocks], ["Partial", d.partial]].map(x => metric(...x))
    }), J("article", {
      className: "cp-v10-chart-card",
      children: [J("div", {
        className: "cp-v10-chart-head",
        children: [H("h2", {
          children: "Planned vs. actual study time"
        }), J("div", {
          className: "cp-v10-chart-legend",
          children: [J("span", {
            children: [H("i", {
              className: "planned"
            }), "Planned " + mins(d.planned)]
          }), J("span", {
            className: "recorded",
            children: [H("i", {
              className: "recorded"
            }), "Recorded " + mins(d.actual)]
          })]
        })]
      }), H("div", {
        className: "cp-v10-chart",
        role: "img",
        "aria-label": "Daily planned and recorded study time; labels show hours and minutes",
        children: d.days.map(bars)
      })]
    }), J("section", {
      className: "cp-v10-data-grid",
      children: [J("div", {
        className: "cp-v10-data-stack",
        children: [rows("Subject distribution", subjects, "Record study minutes and choose a subject in activity details."), rows("Mock performance", [["Average marks", avg == null ? "—" : avg], ["Accuracy", d.answered ? Math.round(100 * d.correct / d.answered) + "%" : "—"], ["Attempted (graded)", d.answered], ["Graded questions", d.graded], ["Recent scores", recent || "—"]])]
      }), J("div", {
        className: "cp-v10-data-stack",
        children: [rows("Activities", [["Completed", d.complete], ["Partial", d.partial], ["Skipped", d.skipped], ["Missed", d.miss], ["In progress", d.inprogress], ["Upcoming", d.upcoming], ["Due", d.due], ["Total", d.count]]), rows("Study time", [["Planned", mins(d.planned)], ["Recorded", mins(d.actual)], ["Upcoming planned", mins(d.upcomingMinutes)], ["Remaining", mins(Math.max(0, d.planned - d.actual))], ["Study streak", d.streak + (d.streak === 1 ? " day" : " days")]])]
      })]
    })]
  });
}
export function CompanionAnalyticsPage(){
 const [params]=useSearchParams(),navigate=useNavigate(),today=dayIso(),weekday=dateObj(today).getDay(),weekStart=shift(today,-weekday),weekEnd=shift(weekStart,6),initialStart=params.get('start')||params.get('from'),initialEnd=params.get('end')||params.get('to'),initialValid=initialStart&&initialEnd&&valid(initialStart,initialEnd),plan=params.get('plan');
 const [period,setPeriod]=useState(initialValid?'Custom':'This week'),[customStart,setCustomStart]=useState(initialValid?initialStart:weekStart),[customEnd,setCustomEnd]=useState(initialValid?initialEnd:weekEnd);
 const start=period==='Custom'?customStart:period==='Today'?today:period==='Last 7 days'?shift(today,-6):period==='This month'?today.slice(0,8)+'01':weekStart,end=period==='Custom'?customEnd:period==='This week'?weekEnd:period==='This month'?dayIso(new Date(dateObj(today).getFullYear(),dateObj(today).getMonth()+1,0)):today;
 const ok=valid(start,end),{data:plans}=useQuery({queryKey:['companion-plans'],queryFn:()=>apiFetch('/api/companion/plans')}),{data,isLoading,error}=useQuery({queryKey:['companion-analytics',plan||'global',start,end],queryFn:()=>apiFetch(`/api/companion/analytics?start_date=${start}&end_date=${end}${plan?'&plan_id='+encodeURIComponent(plan):''}`),enabled:ok});const s=data?.summary;
 const byDate=new Map((s?.days||[]).map(row=>[row.date,row]));
 const days=[];if(ok)for(let d=start;d<=end;d=shift(d,1)){const x=byDate.get(d);days.push({date:d,planned:x?.planned||0,actual:x?.actual||0})}const scores=s?.scores||[],answered=s?.answered??scores.reduce((n,x)=>n+(x.attempted??x.correct+x.wrong),0),correct=s?.correct??scores.reduce((n,x)=>n+x.correct,0),graded=s?.graded??scores.reduce((n,x)=>n+x.total,0);let streak=0;if(s&&ok){const active=new Set(s.active_days||days.filter(d=>d.actual>0).map(d=>d.date));let d=end>today?today:end;if(d===today&&!active.has(d))d=shift(d,-1);for(;d>=start&&active.has(d);d=shift(d,-1))streak++}
 const planLabel=plan?plans?.plans?.find(p=>p.plan_id===plan)?.title||'Study plan':`Global Calendar · ${data?.plan_ids?.length??plans?.plans?.filter(p=>p.show_in_global!==false).length??0} visible plans`;
 return <main className="comp-theme-scope an-page"><div className="an-inner"><header className="an-row"><button onClick={()=>navigate(plan?`/companion/plan/${encodeURIComponent(plan)}`:'/companion/global')}>← Calendar</button><button onClick={()=>navigate('/companion')}>All plans</button></header><div className="an-row an-heading"><div><h1>Progress &amp; analytics</h1><p>{planLabel}</p><small className="cp-v9-exact-range">{ok?rangeLabel(start,end):'Invalid date range'}</small></div><select aria-label="Date range" value={period} onChange={e=>setPeriod(e.target.value)}>{['Today','This week','Last 7 days','This month','Custom'].map(o=><option key={o}>{o}</option>)}</select></div>{period==='Custom'&&<div className="an-row"><label>From <input type="date" value={customStart} onChange={e=>setCustomStart(e.target.value)}/></label><label>To <input type="date" value={customEnd} onChange={e=>setCustomEnd(e.target.value)}/></label></div>}<p className="an-note">Activity records · Completion is measured against due activities, excluding future scheduled work. Study time includes recorded minutes.</p>
 {!ok?<p>Choose a start and end date up to 366 days apart.</p>:error?<p role="alert">{error.message}</p>:isLoading?<p>Loading analytics…</p>:s&&<CPAnalyticsContent data={{...s,days:days.map(x=>({d:x.date,plan:x.planned,actual:x.actual})),scores:scores.map(q=>({...q,score:Number(q.score),finished:Date.parse(q.finished_at)||0})),answered,correct,graded,streak,miss:s.miss??0}}/>}</div></main>
}
