import { useEffect,useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { useQueryClient } from '@tanstack/react-query';

export const MODE_ICON={study:'▤',break:'☕',mock:'▣',analysis:'▥',custom:'◈'};
export function dayIso(d=new Date()){return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
export function atMinute(m){const h=Math.floor(m/60)%24;return `${h%12||12}:${String(m%60).padStart(2,'0')} ${h>=12?'PM':'AM'}`;}
export function timeRange(a,b){return `${atMinute(a)} – ${atMinute(b)}`;}
export function localClock(timeZone,now=new Date()){
  try {
    const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
    return {day:`${parts.year}-${parts.month}-${parts.day}`,minute:Number(parts.hour)*60+Number(parts.minute)};
  } catch{return {day:dayIso(now),minute:now.getHours()*60+now.getMinutes()};}
}
export function canStartMock(block,seg,now=new Date()){
  const clock=localClock(block.timezone||'Asia/Kolkata',now);
  return !block.locked && !seg.locked && (block.block_date<clock.day || (block.block_date===clock.day && block.start_minute<=clock.minute)) &&
    (!!seg.mock_test_id || (seg.question_config?.batches||[]).length>0 || !!seg.question_config?.revision?.enabled);
}
export function invalidateCompanion(client){
  for(const key of ['companion-dashboard','companion-blocks','companion-plans','companion-global','companion-analytics'])client.invalidateQueries({queryKey:[key]});
}

export function CompanionActivityDetails({block,seg,role,linkedResult=null,now=new Date()}){
  const client=useQueryClient(), navigate=useNavigate();
  const [pending,setPending]=useState(false), [error,setError]=useState('');
  const track=seg.track||{state_code:'scheduled',percent:0};
  const [percent,setPercent]=useState(track.percent||0);
  useEffect(()=>setPercent(track.percent||0),[track.percent]);
  const writable=role!=='viewer' && !seg.locked && !block.locked;
  const resultRun=seg.mode==='analysis'?linkedResult:seg.mock_run;
  const result=resultRun?.result;
  async function progress(state,pct){
    setPending(true);setError('');
    try{await apiFetch(`/api/companion/segments/${seg.segment_id}/progress`,{method:'PATCH',body:JSON.stringify({state,completion_percent:pct})});invalidateCompanion(client);}
    catch(e){setError(e.message);}finally{setPending(false);}
  }
  async function backlog(){
    if(!window.confirm('Move this activity to Unscheduled? Its original history is preserved.'))return;
    setPending(true);setError('');
    try{await apiFetch(`/api/companion/plans/${block.plan_id}/backlog`,{method:'POST',body:JSON.stringify({source_segment_id:seg.segment_id})});invalidateCompanion(client);client.invalidateQueries({queryKey:['companion-backlog',block.plan_id]});}
    catch(e){setError(e.message);}finally{setPending(false);}
  }
  async function toggleLock(){
    setPending(true);setError('');
    try{await apiFetch(`/api/companion/segments/${seg.segment_id}/lock`,{method:'PATCH',body:JSON.stringify({locked:!seg.locked})});invalidateCompanion(client);}
    catch(e){setError(e.message);}finally{setPending(false);}
  }
  async function start(reattempt=false){
    setPending(true);setError('');
    try{const res=await apiFetch(`/api/companion/segments/${seg.segment_id}/start-mock${reattempt?'?reattempt=true':''}`,{method:'POST'});invalidateCompanion(client);
      navigate(res.companion?.attemptId?`/analysis/${res.companion.attemptId}`:`/tests/${res.test_id}`);
    }catch(e){setError(e.message);}finally{setPending(false);}
  }
  return <div className="cp-inline-detail" onClick={e=>e.stopPropagation()}>
    {seg.notes&&<p className="cp-detail-notes">{seg.notes}</p>}
    {seg.mode==='mock'?<>
      {result?<div className="cp-mock-result"><strong>{result.score} / {result.max_score??result.total*2} marks</strong><span>{result.attempted??result.correct+result.wrong}/{result.total} attempted · {result.accuracy}% accuracy</span><div className="cp-actions">
        <button onClick={()=>navigate(`/tests/${resultRun.test_id}?attemptId=${resultRun.attempt_id}&mode=analysis`)}>Solution</button>
        <button onClick={()=>navigate(`/analysis/${resultRun.attempt_id}`)}>Analysis</button>
        {writable&&<button disabled={pending} onClick={()=>start(true)}>Reattempt</button>}
      </div></div>:seg.mock_run?.status==='in_progress'? <button className="cp-primary" disabled={pending||!writable} onClick={()=>start(false)}>Resume Mock</button>:
      canStartMock(block,seg,now)&&writable?<button className="cp-primary" disabled={pending} onClick={()=>start(false)}>Start Mock</button>:<small>{!seg.mock_test_id && !seg.question_config?.batches?.length && !seg.question_config?.revision?.enabled?'No questions configured':`Unlocks at block start · ${atMinute(block.start_minute)}`}</small>}
    </>:<>
      {seg.mode==='analysis'&&result&&<div className="cp-mock-result"><strong>{result.score} / {result.max_score??result.total*2} marks</strong><span>{result.attempted??result.correct+result.wrong}/{result.total} attempted</span><div className="cp-actions"><button onClick={()=>navigate(`/tests/${resultRun.test_id}?attemptId=${resultRun.attempt_id}&mode=analysis`)}>Solution</button><button onClick={()=>navigate(`/analysis/${resultRun.attempt_id}`)}>Analysis</button></div></div>}
      <div className="cp-state-line"><span>{track.state||'Scheduled'}</span><strong>{track.percent||0}%</strong></div>
      {writable&&<><div className="cp-actions cp-state-actions">
        <button disabled={pending} onClick={()=>progress('in_progress',track.percent||0)}>Start</button>
        <button disabled={pending} onClick={()=>{setPercent(100);progress('completed',100);}}>Complete</button>
        <button disabled={pending} onClick={()=>{setPercent(0);progress('skipped',0);}}>Skip</button>
      </div><label className="cp-scale">Partial <input aria-label="Completion percentage" type="range" min="0" max="100" step="5" value={percent} disabled={pending} onChange={e=>setPercent(+e.target.value)} onPointerUp={()=>progress(percent===100?'completed':'partial',percent)} onKeyUp={e=>{if(e.key.startsWith('Arrow')||e.key==='Home'||e.key==='End')progress(percent===100?'completed':'partial',percent);}}/><span>{percent}%</span></label></>}
    </>}
    {role!=='viewer'&&<div className="cp-actions">
      {writable&&seg.mode!=='break'&&track.state_code!=='completed'&&seg.mock_run?.status!=='in_progress'&&<button disabled={pending} onClick={backlog}>Unscheduled</button>}
      {['owner','admin'].includes(role)&&!block.locked&&<button disabled={pending} onClick={toggleLock}>{seg.locked?'Unlock':'Lock'}</button>}
    </div>}
    {error&&<small role="alert" className="cp-detail-error">{error}</small>}
  </div>;
}

export function CompanionDayStrip({blocks,role,now,selectedBlock,onEdit,initialSegment,autoScroll=false}){
  const [closed,setClosed]=useState({}),[selected,setSelected]=useState(initialSegment||null);
  const all=blocks.flatMap(b=>b.segments||[]);
  return <div className="cp-day-blocks">{blocks.map(block=>{
    const isClosed=closed[block.block_id]??false;
    const defaultSeg=block.segments.find(s=>s.mode==='mock')||block.segments.find(s=>s.mode==='study')||block.segments[0];
    return <article className="cp-day-block" data-block-id={block.block_id} key={block.block_id}>
      <button className="cp-day-block-header" onClick={()=>{setClosed(c=>({...c,[block.block_id]:!isClosed}));if(isClosed)setSelected(defaultSeg?.segment_id);}} aria-expanded={!isClosed}>
        <span><strong title={block.title}>{block.title}</strong><small>{timeRange(block.start_minute,block.end_minute)}{block.plan_title?' · '+block.plan_title:''}</small></span><span>{isClosed?'⌄':'⌃'}</span>
      </button>
      {!isClosed&&<div className="cp-day-children">{block.segments.map(seg=>{
        const open=selected===seg.segment_id;
        const clock=localClock(block.timezone||'Asia/Kolkata',now), active=clock.day===block.block_date&&clock.minute>=seg.start_minute&&clock.minute<seg.end_minute;
        const linked=all.find(s=>s.segment_id===seg.linked_mock_segment_id)||(seg.auto_link!==false?block.segments.slice(0,block.segments.indexOf(seg)).reverse().find(s=>s.mode==='mock'):null);
        return <div className={`cp-day-activity mode-${seg.mode} ${active?"cp-current":""}`} key={seg.segment_id}>
          <button className="cp-day-activity-head" title={seg.title} onClick={()=>setSelected(open?null:seg.segment_id)} aria-expanded={open}>
            <span className="cp-mode-icon">{MODE_ICON[seg.mode]||'◈'}</span><span className="cp-activity-title"><strong>{seg.title}</strong><small>{timeRange(seg.start_minute,seg.end_minute)}</small></span><span className="cp-mini-status">{seg.track?.percent||0}% {open?'⌃':'⌄'}</span>
          </button>
          {open&&<CompanionActivityDetails key={seg.segment_id} block={block} seg={seg} role={block.my_role||role||'viewer'} linkedResult={linked?.mock_run} now={now}/>}
        </div>;
      })}</div>}
      {onEdit&&<button className="cp-edit-block" onClick={()=>onEdit(block)}>Edit Block</button>}
    </article>;
  })}{!blocks.length&&<div className="cp-empty">No activities scheduled.</div>}</div>;
}
