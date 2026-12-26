import {useState} from 'react';
import {useNavigate,useSearchParams} from 'react-router-dom';
import {useQuery} from '@tanstack/react-query';
import {apiFetch} from '../lib/api';
import {dayIso} from '../components/CompanionActivityDetails';
import '../styles/companion.css';
function hours(m){return `${Math.floor((m||0)/60)}h ${(m||0)%60}m`;}
export function CompanionAnalyticsPage(){
  const [params]=useSearchParams(),navigate=useNavigate();
  const [start,setStart]=useState(params.get('start')||dayIso()),[end,setEnd]=useState(params.get('end')||dayIso());
  const plan=params.get('plan');
  const {data,isLoading,error}=useQuery({queryKey:['companion-analytics',plan||'global',start,end],queryFn:()=>apiFetch(`/api/companion/analytics?start_date=${start}&end_date=${end}${plan?'&plan_id='+encodeURIComponent(plan):''}`),enabled:start<=end});
  const s=data?.summary;
  return <main className="comp-theme-scope cp-analytics-page">
    <header><button className="gcal-pill-btn" onClick={()=>navigate(-1)}>← Calendar</button><div><h1>Study Analysis</h1><p>Actual activity progress and mock performance.</p></div></header>
    <div className="cp-analytics-period"><label>From <input type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>To <input type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label></div>
    {start>end?<p>Choose an end date after the start.</p>:error?<p role="alert">{error.message}</p>:isLoading?<p>Loading analysis…</p>:s&&<>
      <div className="cp-stat-grid">{[['Planned time',hours(s.planned)],['Recorded study',hours(s.actual)],['Completed',s.complete+'/'+s.due],['Completion',s.percent+'%'],['Partial',s.partial],['Skipped',s.skipped],['In progress',s.inprogress],['Mock results',s.mocks]].map(([label,value])=><article key={label}><small>{label}</small><strong>{value}</strong></article>)}</div>
      <section className="cp-analytics-table"><h2>Activity breakdown</h2><table><thead><tr><th>Type</th><th>Planned</th><th>Actual</th><th>Completed</th></tr></thead><tbody>{(s.modes||[]).map(x=><tr key={x.mode}><td>{x.mode}</td><td>{hours(x.planned)}</td><td>{hours(x.actual)}</td><td>{x.complete}/{x.activities}</td></tr>)}</tbody></table></section>
      <section className="cp-analytics-table"><h2>Daily progress</h2>{s.days?.map(d=><div className="cp-daily-progress" key={d.date}><span>{d.date}</span><div className="cp-progress-line"><i style={{width:Math.min(100,d.planned?100*d.actual/d.planned:0)+'%'}}/></div><small>{hours(d.actual)} / {hours(d.planned)}</small></div>)}</section>
      <section className="cp-analytics-table"><h2>Mock performance</h2>{s.scores?.length?<table><thead><tr><th>Marks</th><th>Attempted</th><th>Accuracy</th><th>Time</th></tr></thead><tbody>{s.scores.map((r,i)=><tr key={i}><td>{r.score}/{r.max_score??r.total*2}</td><td>{r.attempted??r.correct+r.wrong}/{r.total}</td><td>{r.accuracy}%</td><td>{hours(Math.round(r.seconds/60))}</td></tr>)}</tbody></table>:<p>No completed mock results in this period.</p>}</section>
    </>}
  </main>;
}
