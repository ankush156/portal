import { useEffect,useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen,Target,Coffee,ChartNoAxesCombined,Clock,LockKeyhole,LockKeyholeOpen,Pencil,X,ChevronDown } from 'lucide-react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import '../styles/companion-v16-activity.css';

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
export function canStartMock(block,seg,now=new Date(),requireConfig=true){
  const clock=localClock(block.timezone||'Asia/Kolkata',now);
  return !block.locked && !seg.locked && (block.block_date<clock.day || (block.block_date===clock.day && block.start_minute<=clock.minute)) &&
    (!requireConfig || seg.mock_run?.status==='in_progress' || !!seg.mock_test_id || (seg.question_config?.batches||[]).length>0 || !!seg.question_config?.revision?.enabled);
}
export function invalidateCompanion(client){
  for(const key of ['companion-dashboard','companion-blocks','companion-plans','companion-global','companion-analytics'])client.invalidateQueries({queryKey:[key]});
}

const STATUS=[['skipped','Skipped','#d6344b'],['scheduled','Scheduled','#8894a5'],['in_progress','In progress','#2764e8'],['partial','Partially completed','#e88516'],['completed','Completed','#009961']];
const MODES={study:[BookOpen,'#00a96b'],mock:[Target,'#8554ec'],break:[Coffee,'#ec9108'],analysis:[ChartNoAxesCombined,'#3085f1']};
const draftFrom=seg=>({state:seg.track?.state_code||'scheduled',percent:seg.track?.percent||0,notes:seg.track?.personal_notes||seg.notes||'',remarks:seg.track?.remarks||'',subject:seg.track?.subject_label||seg.subject_name||'Unassigned',kind:seg.track?.activity_type||seg.activity_type||'Study'});
const statusIndex=state=>Math.max(0,STATUS.findIndex(x=>x[0]===state)===-1?1:STATUS.findIndex(x=>x[0]===state));
function initialDraft(seg,preset){const d=draftFrom(seg),match=STATUS.find(x=>x[0]===preset||x[1]===preset);if(!match)return d;const state=match[0];return {...d,state,percent:state==='completed'?100:state==='partial'?(d.state==='partial'?d.percent:50):state==='in_progress'?d.percent:0};}
const editRole=role=>['owner','admin','editor'].includes(role);
const duration=(a,b)=>Math.max(0,b-a);
const minutesText=n=>Math.floor(n/60)+'h '+n%60+'m total';
export function resolveLinkedMock(block,seg,blocks=[block]){
  const actual=seg.linked_mock_segment_id;
  if(actual){for(const sourceBlock of blocks){const source=(sourceBlock.segments||[]).find(s=>s.segment_id===actual&&s.mode==='mock');if(source)return {seg:source,block:sourceBlock};}return null;}
  if(seg.auto_link!==false){const segments=block.segments||[],index=segments.findIndex(s=>s.segment_id===seg.segment_id),source=segments.slice(0,Math.max(index,0)).reverse().find(s=>s.mode==='mock');if(source)return {seg:source,block};}
  return null;
}
function MarkdownNotes({mode,text,set,disabled=false}){
  const [preview,setPreview]=useState(disabled||!!text);
  useEffect(()=>{if(disabled)setPreview(true)},[disabled]);
  return <section className="cp-v16-notes"><div className="act-row"><b>{({study:'Study',mock:'Mock',break:'Break',analysis:'Analysis'})[mode]||'Activity'} notes</b>{!disabled&&<div>{['Write','Preview'].map((label,i)=><button type="button" key={label} className={'de-tab-btn '+(preview===!!i?'active':'')} onClick={()=>setPreview(!!i)}>{label}</button>)}</div>}</div>{preview?<div className="act-md" dangerouslySetInnerHTML={{__html:DOMPurify.sanitize(marked.parse(text||'No notes yet.',{breaks:true}),{ALLOWED_TAGS:['p','strong','em','h1','h2','h3','h4','h5','h6','ul','ol','li','br','a','code','pre','blockquote','del','input'],ALLOWED_ATTR:['href','type','checked','disabled'],ALLOWED_URI_REGEXP:/^https?:\/\//i})}}/>:<><textarea aria-label="Study notes" rows={4} value={text} onChange={e=>set(e.target.value)} placeholder={'## Topics\n- [ ] Complete practice set'}/><small>Markdown · **bold** · *italic* · - [ ] task · [link](https://…)</small></>}</section>
}
function QuestionAnalysis({run,mode}){
  const enabled=!!(run.result&&run.attempt_id&&run.test_id);
  const attempt=useQuery({queryKey:['companion-attempt',run.attempt_id],queryFn:()=>apiFetch('/api/attempts/'+encodeURIComponent(run.attempt_id)),enabled});
  const test=useQuery({queryKey:['companion-submitted-test',run.test_id,run.attempt_id],queryFn:()=>apiFetch('/api/tests/'+encodeURIComponent(run.test_id)),enabled});
  if(!enabled)return null;
  if(attempt.isLoading||test.isLoading)return <small>Loading submitted answers…</small>;
  if(!attempt.data||!test.data||attempt.data.testId!==run.test_id)return <small>Unable to load submitted answers.</small>;
  const answers=new Map(attempt.data.answers.map(answer=>[answer.questionId,answer]));
  const solution=mode==='solution';
  return <div className="cp-result-analysis"><b>{solution?'Solution':'Question-wise analysis'}</b>
    <small>Graded answers from this submitted attempt.</small>
    {test.data.questions.map((q,i)=>{
      const answer=answers.get(q.questionId);
      const options=['A','B','C','D'].map(key=>q['option'+key]);
      const index=value=>value?(['a','b','c','d'].includes(String(value).toLowerCase())?String(value).toLowerCase().charCodeAt(0)-97:options.indexOf(value)):-1;
      const selected=index(answer?.selectedAnswer),correct=index(q.correctAnswer);
      const status=correct<0?'Ungraded':selected<0?'Skipped':answer.isCorrect?'Correct':'Wrong';
      return <details key={q.questionId}><summary><span>{i+1}. {q.questionText||q.question}</span><b data-status={status}>{status}</b></summary>
        <small>Your answer: {options[selected]||'Not answered'}</small>
        {correct>=0&&<small>Correct answer: {options[correct]}</small>}
        {solution&&options.map((text,j)=><span key={j} className={'cp-result-option '+(j===correct?'correct':j===selected?'wrong':'')}>{'ABCD'[j]}. {text}{j===correct?' ✓':j===selected?' · Your answer':''}</span>)}
      </details>
    })}
  </div>
}
function MockResult({run,source,sourceBlock,editable,pending=false,onStart,error,now}){
  const [analysis,setAnalysis]=useState(null);
  const r=run?.result;
  if(!r)return pending?<div className="cp-mock-result"><div className="cp-result-head"><b>Mock Result</b><small>{run?.status==='in_progress'?'In progress':'Not attempted'}</small></div><small className="cp-result-pending">The result will appear after the linked mock is submitted.</small></div>:null;
  const attempted=r.attempted??((r.correct||0)+(r.wrong||0)),seconds=r.seconds||0;
  const fmt=(s)=>Number.isFinite(Number(s))?Number(Number(s).toFixed(2)):'—';
  return <div className="cp-mock-result">
    <div className="cp-result-head"><b>Mock Result</b><small>Submitted</small></div>
    <div className="cp-result-score"><div><strong>{fmt(r.score)}</strong><span> / {fmt(r.max_score)}</span></div><div><b>{fmt(r.accuracy)}%</b><small>Accuracy</small></div></div>
    <div className="cp-result-bar" aria-label={r.correct+' correct, '+r.wrong+' wrong, '+r.skipped+' skipped'}>{[[r.correct,'#00a96b'],[r.wrong,'#df6271'],[r.skipped,'#9da9ba']].map(([n,color],i)=><span key={i} style={{flex:n||0,background:color}}/>)}</div>
    <small>Attempted: {attempted} / {r.total}</small>
    <div className="cp-result-metrics"><span><b style={{color:'#009961'}}>{r.correct}</b> Correct</span><span><b style={{color:'#d6344b'}}>{r.wrong}</b> Wrong</span><span><b>{r.skipped}</b> Skipped</span></div>
    <small>Time taken: {Math.floor(seconds/60)}m {seconds%60}s</small>
    <div className="cp-result-actions"><button type="button" className="de-detail-btn" disabled={!run.test_id||!run.attempt_id} aria-pressed={analysis==='solution'} onClick={()=>setAnalysis(v=>v==='solution'?null:'solution')}>Solution</button><button type="button" className="de-detail-btn" aria-pressed={analysis==='analysis'} disabled={!run.attempt_id} onClick={()=>setAnalysis(v=>v==='analysis'?null:'analysis')}>Analysis</button>{editable&&source&&<button type="button" className="de-detail-btn" disabled={!sourceBlock||!canStartMock(sourceBlock,source,now,false)} onClick={()=>onStart(source,true)}>Reattempt</button>}</div>
    {analysis&&<QuestionAnalysis run={run} mode={analysis}/>}
    {error&&<small role="alert">{error}</small>}
  </div>
}

export function CompanionActivityDetails({block,seg,role,linkedResult=null,linkedSource=null,linkedBlock=null,now=new Date(),onEdit=null,initialStatus=null,onDirtyChange=null}){
  const client=useQueryClient(),navigate=useNavigate();
  const [pending,setPending]=useState(false),[error,setError]=useState(''),[draft,setDraft]=useState(()=>initialDraft(seg,initialStatus)),[preview,setPreview]=useState(null),[editing,setEditing]=useState(!!initialStatus),[rescheduling,setRescheduling]=useState(false),[resDate,setResDate]=useState(block.block_date),[resTime,setResTime]=useState(String(Math.floor(seg.start_minute/60)).padStart(2,'0')+':'+String(seg.start_minute%60).padStart(2,'0'));
  const current=seg.track||{state_code:'scheduled',percent:0};
  const writable=(editRole(role)||role==="viewer")&&!seg.locked&&!block.locked;
  useEffect(()=>{setDraft(initialDraft(seg,initialStatus));setEditing(!!initialStatus);setRescheduling(false);setResDate(block.block_date);setPreview(null);setError('')},[seg.segment_id,initialStatus]);
  useEffect(()=>{if(!editing)setDraft(draftFrom(seg))},[current.state_code,current.percent,current.personal_notes,current.remarks,current.subject_label,current.activity_type,seg.notes]);
  useEffect(()=>{onDirtyChange?.(!!editing);return()=>onDirtyChange?.(false)},[editing,onDirtyChange]);
  const {data:hierarchy}=useQuery({queryKey:['hierarchy'],queryFn:()=>apiFetch('/api/hierarchy'),enabled:seg.mode==='study',staleTime:30*60_000});
  const subj=current.subject_label||seg.subject_name||(hierarchy?.subjects||[]).find(s=>String(s.subjectId)===String(seg.subject_id))?.name||'Unassigned';
  const mock=seg.mode==='mock',analysis=seg.mode==='analysis',localLink=analysis?resolveLinkedMock(block,seg):null;
  const source=mock?seg:linkedSource||localLink?.seg;
  const sourceBlock=mock?block:linkedBlock||localLink?.block;
  const run=mock?seg.mock_run:linkedResult||source?.mock_run;
  const k=preview??statusIndex(draft.state),batches=seg.question_config?.batches||[];
  const count=run?.result?.total??(batches.reduce((n,b)=>n+Math.max(0,Number(b.count)||0),0)+(seg.question_config?.revision?.enabled?Number(seg.question_config.revision.count)||0:0));
  function choose(i){
    setPreview(null);
    if(!writable||pending)return;
    const state=STATUS[i][0];
    const next={...draft,state,percent:state==='completed'?100:state==='partial'?(draft.state==='partial'?draft.percent:50):state==='in_progress'?draft.percent:0};
    if(editing)setDraft(next);
    else progress(null,next);
  }
  async function progress(e,values=draft){
    e?.preventDefault();
    if(!writable||pending)return;
    if(client.getQueryData(['companion-preferences'])?.calendar_settings?.status&&values.state!==(current.state_code||'scheduled')&&!window.confirm('Mark as '+STATUS[statusIndex(values.state)][1]+'?'))return;
    setPending(true);setError('');
    try{if(rescheduling){const [h,m]=resTime.split(':').map(Number);await apiFetch('/api/companion/segments/'+encodeURIComponent(seg.segment_id)+'/reschedule',{method:'POST',body:JSON.stringify({block_date:resDate,start_minute:h*60+m,allow_overlap:client.getQueryData(['companion-preferences'])?.calendar_settings?.conflict==='allow'})});setRescheduling(false);setEditing(false);invalidateCompanion(client);client.invalidateQueries({queryKey:['companion-backlog',block.plan_id]});return;}const data=await apiFetch('/api/companion/segments/'+encodeURIComponent(seg.segment_id)+'/progress',{method:'PATCH',body:JSON.stringify({state:values.state,completion_percent:values.percent,subject_label:values.subject,activity_type:seg.mode==='study'?values.kind:undefined,...(values.notes!==(current.personal_notes||seg.notes||'')?{personal_notes:values.notes}:{}),...(values.remarks!==(current.remarks||'')?{remarks:values.remarks}:{})})});
      const saved=data.track||{};setDraft(p=>({...p,state:saved.state_code||p.state,percent:saved.percent??p.percent,notes:saved.personal_notes??p.notes,remarks:saved.remarks??p.remarks,subject:saved.subject_label??p.subject,kind:saved.activity_type??p.kind}));setEditing(false);invalidateCompanion(client);
    }catch(e){setError(e.message)}finally{setPending(false)}
  }
  async function backlog(){if(!window.confirm('Move this activity to Unscheduled? Its original history is preserved.'))return;setPending(true);setError('');try{await apiFetch('/api/companion/plans/'+encodeURIComponent(block.plan_id)+'/backlog',{method:'POST',body:JSON.stringify({source_segment_id:seg.segment_id})});invalidateCompanion(client);client.invalidateQueries({queryKey:['companion-backlog',block.plan_id]})}catch(e){setError(e.message)}finally{setPending(false)}}
  async function start(sourceSeg,reattempt=false){setPending(true);setError('');try{const res=await apiFetch('/api/companion/segments/'+encodeURIComponent(sourceSeg.segment_id)+'/start-mock'+(reattempt?'?reattempt=true':''),{method:'POST'});invalidateCompanion(client);navigate(res.companion?.attemptId?'/analysis/'+res.companion.attemptId:'/tests/'+res.test_id)}catch(e){setError(e.message)}finally{setPending(false)}}
  const canLaunch=writable&&canStartMock(block, seg,now);
  const actions=[<button type="button" key="notes" onClick={()=>setEditing(true)}>Edit progress</button>];
  if(editRole(role)&&writable&&seg.mode!=='break'&&['partial','skipped'].includes(current.state_code)&&seg.mock_run?.status!=='in_progress')actions.push(<button type="button" key="backlog" disabled={pending} onClick={backlog}>Unscheduled</button>);
  return <form className="cp-v16-activity-form" aria-label="Activity progress" onSubmit={progress} onClick={e=>e.stopPropagation()}>
    <div className="dn-line"><Clock size={16}/>{timeRange(seg.start_minute,seg.end_minute)}{editing&&editRole(role)&&writable&&['partial','skipped'].includes(current.state_code)&&<button type="button" style={{marginLeft:'auto'}} onClick={()=>setRescheduling(x=>!x)}>{rescheduling?'Keep time':'Reschedule'}</button>}</div>{rescheduling&&<div className="dn-grid"><label>Date<input type="date" value={resDate} onChange={e=>setResDate(e.target.value)}/></label><label>Start time<input type="time" value={resTime} onChange={e=>setResTime(e.target.value)}/></label></div>}
    <small>{mock?(count?count+' questions':'Questions not loaded')+' · '+batches.length+' batches':seg.mode==='study'?(current.activity_type||seg.activity_type||'Study')+' · '+subj:seg.mode==='break'?'Break':'Analysis'}</small>
    <div className="dn-line"><b>Mark as</b><b style={{marginLeft:'auto',color:STATUS[k][2]}}>{STATUS[k][1]}</b></div>
    <div className="dn-status"><input disabled={!writable||pending} type="range" min="0" max="4" step="1" aria-label="Activity status" aria-valuetext={STATUS[k][1]} value={k} onChange={e=>setPreview(+e.target.value)} onPointerUp={e=>choose(+e.currentTarget.value)} onPointerCancel={()=>setPreview(null)} onKeyUp={()=>{if(preview!==null)choose(preview)}}/>{STATUS.map(([code,label,color],i)=><button type="button" disabled={!writable||pending} key={code} onClick={()=>choose(i)} style={{'--dot':color}} aria-pressed={i===k}>{label}</button>)}</div>
    {editing&&writable?<>{draft.state==='partial'&&<label>Completion %<div className="cp-v16-percent"><input type="range" aria-label="Completion percentage" min="0" max="99" step="1" value={draft.percent} onChange={e=>setDraft(p=>({...p,percent:+e.target.value}))}/><b>{draft.percent}%</b></div></label>}<div className="dn-grid"><label>Subject<select value={draft.subject} onChange={e=>setDraft(p=>({...p,subject:e.target.value}))}>{[...new Set(['Unassigned','Maths','Reasoning','English','General Awareness','Other',draft.subject,...(hierarchy?.subjects||[]).map(s=>s.name).filter(Boolean)])].map(s=><option key={s}>{s}</option>)}</select></label>{seg.mode==='study'&&<label>Activity type<select value={draft.kind} onChange={e=>setDraft(p=>({...p,kind:e.target.value}))}>{['Study','Revision','Breaks','Custom activities'].map(s=><option key={s}>{s}</option>)}</select></label>}</div><MarkdownNotes mode={seg.mode} text={draft.notes} set={notes=>setDraft(p=>({...p,notes}))}/><label>Remarks<input value={draft.remarks} onChange={e=>setDraft(p=>({...p,remarks:e.target.value}))}/></label><div className="dn-line cp-v16-save"><button type="button" onClick={()=>{setDraft(draftFrom(seg));setEditing(false);setRescheduling(false);setError('')}}>Cancel</button><button className="dn-save" type="submit" disabled={pending}>{pending?'Saving…':'Save changes'}</button></div></>:<>
      {!!draft.notes&&<div className="dn-read"><MarkdownNotes mode={seg.mode} text={draft.notes} disabled/></div>}
      {analysis&&(source||run?<div className="cp-linked-mock"><small className="cp-linked-mock-name">Linked mock: {source?.title||'Mock test'}</small><MockResult run={run} source={source} sourceBlock={sourceBlock} pending editable={writable&&!!source&&(editRole(sourceBlock?.my_role||role)||(sourceBlock?.my_role||role)==='viewer')&&!source?.locked&&!sourceBlock?.locked} onStart={start} now={now}/></div>:<small className="cp-linked-mock-state">{seg.linked_mock_segment_id?'Linked mock unavailable.':'Choose a linked mock to see its result.'}</small>)}
      {mock&&<><MockResult run={run} source={seg} sourceBlock={block} editable={writable} onStart={start} now={now}/>{!run?.result&&writable&&(canLaunch?<button className="dn-save" type="button" disabled={pending} onClick={()=>start(seg)}>{run?.status==='in_progress'?'Resume mock':'Start mock'}</button>:<small>{!seg.mock_test_id&&!batches.length&&!seg.question_config?.revision?.enabled?'Add valid questions in Configure Mock before starting.':'Available from study block start · '+block.block_date+' '+atMinute(block.start_minute)}</small>)}</>}
      {!writable&&<small>Read only</small>}
      {writable&&<div className="dn-line cp-v16-secondary">{actions}</div>}
    </>}
    {error&&<div role="alert" style={{color:'var(--c-rose)'}}>{error}</div>}
  </form>
}
export function CompanionBlockDetails({block,initialSegment,initialStatus=null,role,onEdit,onClose,now=new Date(),allBlocks=[]}){
  const client=useQueryClient(),rows=block.segments||[],writable=editRole(role)&&!block.locked;
  const pick=()=>rows.find(r=>r.segment_id===initialSegment)?.segment_id||(rows.find(r=>r.mode==='mock')||rows.find(r=>r.mode==='study')||rows[0])?.segment_id;
  const [selected,setSelected]=useState(pick),[error,setError]=useState(''),[dirty,setDirty]=useState(false);
  useEffect(()=>{setSelected(pick());setError('')},[block.block_id,initialSegment]);
  const active=rows.find(s=>s.segment_id===selected);
  const guard=()=>!dirty||client.getQueryData(['companion-preferences'])?.calendar_settings?.discard===false||window.confirm('Discard unsaved changes?');
  function toggle(id){if(guard())setSelected(s=>s===id?null:id)}
  async function lock(){if(!active||!writable||!['owner','admin'].includes(role))return;try{await apiFetch('/api/companion/segments/'+encodeURIComponent(active.segment_id)+'/lock',{method:'PATCH',body:JSON.stringify({locked:!active.locked})});invalidateCompanion(client)}catch(e){setError(e.message)}}
  return <aside className="dn cp-v16-details" aria-label="Activity details">
    <header><div className="dn-line"><strong>{block.title}</strong>{active&&writable&&['owner','admin'].includes(role)&&<button type="button" title={active.locked?'Unlock activity':'Lock activity'} onClick={lock}>{active.locked?<LockKeyhole size={15}/>:<LockKeyholeOpen size={15}/>}</button>}{writable&&!active?.locked&&onEdit&&<button type="button" onClick={()=>{if(guard())onEdit(block,active?.segment_id)}}><Pencil size={13}/> Edit</button>}{!writable&&<LockKeyhole size={15}/>}{onClose&&<button type="button" aria-label="Close activity details" onClick={()=>{if(guard())onClose()}}><X size={16}/></button>}</div><small>{new Date(block.block_date+'T12:00').toLocaleDateString('en',{weekday:'short',day:'numeric',month:'short',year:'numeric'})} · {timeRange(block.start_minute,block.end_minute)}</small></header>
    <main><section className="dn-over"><b>Block overview</b><div className="dn-line">{rows.length} {rows.length===1?'activity':'activities'}<span style={{marginLeft:'auto'}}>{minutesText(duration(block.start_minute,block.end_minute))}</span></div><div style={{display:'flex',overflow:'hidden',borderRadius:6}}>{rows.map(s=><button type="button" key={s.segment_id} title={s.title+' · '+timeRange(s.start_minute,s.end_minute)} onClick={()=>toggle(s.segment_id)} style={{flex:duration(s.start_minute,s.end_minute),background:(MODES[s.mode]||MODES.study)[1]+'40',height:18,padding:0,borderRadius:0,border:'none'}}/>)}</div><small className="dn-line">{atMinute(block.start_minute)}<span style={{marginLeft:'auto'}}>{atMinute(block.end_minute)}</span></small></section>
    <h4>ACTIVITIES</h4>{rows.map(s=>{const [Icon,color]=MODES[s.mode]||MODES.study,open=selected===s.segment_id,link=resolveLinkedMock(block,s,[block,...allBlocks]);return <section className="dn-item" key={s.segment_id}><button type="button" aria-expanded={open} className="dn-line" style={{width:'100%',background:color+'18',padding:11,border:0}} onClick={()=>toggle(s.segment_id)}><Icon size={17} color={color}/><b style={{marginRight:'auto',textAlign:'left'}}>{s.title}</b><small>{duration(s.start_minute,s.end_minute)} min</small>{s.locked&&<LockKeyhole size={13}/>}<ChevronDown size={15} style={{transform:open?'rotate(180deg)':''}}/></button>{open&&<CompanionActivityDetails key={s.segment_id} block={block} seg={s} role={role} linkedSource={link?.seg} linkedBlock={link?.block} linkedResult={link?.seg?.mock_run} now={now} onEdit={onEdit} initialStatus={s.segment_id===initialSegment?initialStatus:null} onDirtyChange={setDirty}/>}</section>})}{error&&<small role="alert">{error}</small>}</main>
  </aside>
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
