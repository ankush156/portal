import {jsx,jsxs} from 'react/jsx-runtime';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import '../styles/companion.css';
import {CompanionBlockDetails,MODE_ICON,invalidateCompanion} from '../components/CompanionActivityDetails';
import {CompanionV16BlockEditor} from '../components/CompanionV16BlockEditor';
import { BookOpen, Menu, ChevronLeft, ChevronRight, ChevronDown, Search, SlidersHorizontal, ListFilter, ChartNoAxesCombined, BarChart3, History, Settings, ListTodo, Coffee, CalendarCheck, Pencil, MoreHorizontal, Lock, Unlock, Copy, Clipboard, Repeat, Trash2, CalendarDays, CheckCircle, MoveRight } from 'lucide-react';
import '../styles/companion-v16-calendar.css';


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

function fmtMinute(m,format=12) {
  if (format===24)return String(Math.floor(m/60)%24).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
  if (m >= 1440) return '12:00 AM';
  const h24 = Math.floor(m / 60) % 24;
  const mins = m % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${suffix}`;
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

const cardIcons={study:BookOpen,mock:CalendarCheck,break:Coffee,analysis:BarChart3};
function timeRange(start,end,format=12){
 const a=fmtMinute(start,format),b=fmtMinute(end,format),am=a.match(/ (AM|PM)$/),bm=b.match(/ (AM|PM)$/);
 return am&&bm&&am[1]===bm[1]?a.slice(0,-3)+'–'+b:a+'–'+b;
}
function cpHumanMinutes(value){
 const minutes=Math.max(0,Math.round(Number(value)||0)),h=Math.floor(minutes/60),m=minutes%60;
 return h?h+"h"+(m?" "+m+"m":""):m+"m";
}
function CPProgressGlyph({kind}){
 const H=jsx,J=jsxs;
 const paths={target:"M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z",done:"M4 4h16v16H4zM7 12l3 3 7-7",mock:"M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4",partial:"M12 3a9 9 0 1 0 9 9M12 3v9h9",missed:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM9 9l6 6M15 9l-6 6",arrow:"M6 18L18 6M8 6h10v10"};
 return H("svg",{className:"cp-v10-progress-icon",width:16,height:16,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:1.8,strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":true,children:H("path",{d:paths[kind]||paths.target})});
}
function CPGlobalTodayProgress({plan,stats,bounds,navigate}){
 const H=jsx,J=jsxs,n=stats,ratio=n.planned?Math.round(100*n.actual/n.planned):null,global=plan.global,plans=plan.visiblePlanIds?.length||0;
 return J("section",{className:"cp-v10-global-progress","aria-label":global?"Today's progress across visible plans":"Today's progress for this plan",children:[
  J("div",{className:"cp-v10-progress-title",children:[H(CPProgressGlyph,{kind:"target"}),H("strong",{children:"Today's progress"})]}),
  J("div",{className:"cp-v10-progress-hours",children:[H("strong",{children:cpHumanMinutes(n.actual)+" / "+cpHumanMinutes(n.planned)}),H("span",{className:"cp-v10-progress-pct",title:"Recorded time as a percentage of planned time",children:ratio===null?"—":ratio+"%"})]}),
  H("div",{className:"cp-v10-progress-track",role:"progressbar","aria-label":"Recorded study time versus planned study time","aria-valuemin":0,"aria-valuemax":100,"aria-valuenow":Math.min(100,ratio||0),"aria-valuetext":cpHumanMinutes(n.actual)+" recorded of "+cpHumanMinutes(n.planned)+" planned",children:H("i",{style:{width:Math.min(100,ratio||0)+"%"}})}),
  J("div",{className:"cp-v10-progress-metrics",children:[
   J("span",{children:[H(CPProgressGlyph,{kind:"done"}),H("b",{children:n.complete+"/"+n.due+" due done"})]}),
   J("span",{children:[H(CPProgressGlyph,{kind:"mock"}),H("b",{children:n.mocks+" "+(n.mocks===1?"mock":"mocks")})]})
  ]}),
  J("div",{className:"cp-v10-progress-minor",children:[J("span",{children:[H(CPProgressGlyph,{kind:"partial"}),n.partial+" partial"]}),J("span",{children:[H(CPProgressGlyph,{kind:"missed"}),n.miss+" missed"]})]}),
  J("div",{className:"cp-v10-progress-footer",children:[H("small",{children:global?"Across "+plans+" visible "+(plans===1?"plan":"plans"):"Today · this plan"}),J("button",{type:"button",title:global?"Open today's aggregate analytics":"Open today's plan analytics",onClick:()=>navigate('/companion/analytics?start='+bounds.start+'&end='+bounds.end+(global?'':'&plan='+plan.plan_id)),children:["Analytics ",H(CPProgressGlyph,{kind:"arrow"})]})]})
 ]});
}
function cpCardGeometry(block,other,lo,hi,h){
 const start=Math.max(lo*60,block.start_minute),end=Math.min(hi*60,block.end_minute);
 const top=(start/60-lo)*h+2,height=Math.max((end-start)*h/60-4,9);
 const occupied=other.filter(x=>x!==block&&x.block_id!==block.block_id);
 if(height>=44||block.original?.segments?.length>1||block.segments?.length>1||occupied.some(x=>x.start_minute<end&&x.end_minute>start))return {top,height};
 const before=occupied.filter(x=>x.end_minute<=start).reduce((m,x)=>Math.max(m,x.end_minute),lo*60);
 const after=occupied.filter(x=>x.start_minute>=end).reduce((m,x)=>Math.min(m,x.start_minute),hi*60);
 const down=Math.max(0,(after-end)*h/60),up=Math.max(0,(start-before)*h/60);
 const add=Math.min(44-height,down),above=Math.min(44-height-add,up);
 return {top:top-above,height:height+add+above,expanded:add+above>0};
}
function cpV9Visible(rows,height,hasSource=false){
 const header=hasSource?43:30,available=Math.max(0,height-header-5);
 if(available>=rows.length*29+Math.max(0,rows.length-1)*2)return rows.length;
 return Math.max(0,Math.min(rows.length,Math.floor((available-15)/31)));
}

function CalendarCardContents({block,height,draft,onSegment,onEdit,onMenu,source,format=12}){
 const segments=block.segments?.length?block.segments:[{mode:'study',title:block.title,start_minute:block.start_minute,end_minute:block.end_minute}];
 const MainIcon=cardIcons[segments[0]?.mode]||BookOpen;
 const limit=cpV9Visible(segments,height,!!source);
 const same=segments.length===1&&segments[0].title===block.title&&segments[0].start_minute===block.start_minute&&segments[0].end_minute===block.end_minute;
 return <>
  <div className="gcal-event-head"><div className="gcal-event-head-row"><span className="gcal-event-title"><MainIcon size={14}/><span title={block.title}>{block.title||'New Study Block'}</span></span>{onEdit&&<div className="blocktools"><button type="button" title="Edit block" onClick={e=>{e.stopPropagation();onEdit();}}><Pencil size={14}/></button><button type="button" title="More actions" onClick={e=>{e.stopPropagation();onMenu?.(e);}}><MoreHorizontal size={14}/></button></div>}</div><span className="gcal-event-time" title={fmtMinute(block.start_minute,format)+' – '+fmtMinute(block.end_minute,format)}>{timeRange(block.start_minute,block.end_minute,format)}</span>{source&&<small className="cp-source-badge">{source}</small>}</div>
  {(!same||draft)&&<><div className="gcal-seg-list">{segments.slice(0,limit).map((seg,i)=>{const Icon=cardIcons[seg.mode]||BookOpen;return <div key={seg.segment_id||seg.uid||i} className={'gcal-seg-chip mode-'+seg.mode} data-mood={seg.mode} style={{flex:Math.max(1,seg.end_minute-seg.start_minute)+' 1 0%'}} onClick={onSegment?e=>onSegment(e,seg):undefined} title={seg.title+' ('+fmtMinute(seg.start_minute,format)+' – '+fmtMinute(seg.end_minute,format)+')'}><Icon size={15}/><div className="cp-v6-activity-text"><div className="gcal-seg-chip-title">{seg.title||block.title}</div><span className="gcal-seg-chip-time">{timeRange(seg.start_minute,seg.end_minute,format)}</span></div></div>})}</div>{limit<segments.length&&height>=37&&<small className="cp-v9-more">+{segments.length-limit} more</small>}</>}
 </>;
}

const datePlus=(date,days)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)};
const rangeDates=(from,to)=>{const count=Math.round((Date.parse(to)-Date.parse(from))/86400000)+1;return count>0&&count<=366?Array.from({length:count},(_,i)=>datePlus(from,i)):[]};
const snapAt=(element,y,slotHeight,start,end,snap)=>Math.max(start*60,Math.min(end*60-15,Math.round((start*60+(y-element.getBoundingClientRect().top)*60/slotHeight)/snap)*snap));
function CopyDatesPanel({block,anchor,settings,onClose,onCopy}){
  const [mode,setMode]=useState('Dates'),[month,setMonth]=useState(block.block_date.slice(0,7)+'-01'),[picked,setPicked]=useState([]),[from,setFrom]=useState(block.block_date),[through,setThrough]=useState(datePlus(block.block_date,7)),[weekdays,setWeekdays]=useState([]),[keep,setKeep]=useState(true),[minute,setMinute]=useState(block.start_minute),[skipped,setSkipped]=useState([]),[overrides,setOverrides]=useState({}),[error,setError]=useState(''),[pending,setPending]=useState(false);
  const length=block.end_minute-block.start_minute,base=keep?block.start_minute:minute,days=mode==='Dates'?[...picked].sort():rangeDates(from,through).filter(d=>mode==='Range'||weekdays.includes(new Date(d+'T12:00:00Z').getUTCDay()));
  const first=days[0],last=days.at(-1);
  const {data:busy,isFetching,error:busyError}=useQuery({queryKey:['companion-copy-preview',block.plan_id,first,last],queryFn:()=>apiFetch('/api/companion/plans/'+encodeURIComponent(block.plan_id)+'/blocks?start_date='+first+'&end_date='+last),enabled:!!first&&!!last});
  const occupied=[...(busy?.blocks||[]),...(busy?.busy_blocks||[])],conflicts=(date,start)=>occupied.filter(b=>b.block_date===date&&b.start_minute<start+length&&b.end_minute>start);
  const rows=days.map(date=>{const start=overrides[date]??base;return {date,start,conflicts:conflicts(date,start),skip:skipped.includes(date)}});
  const active=rows.filter(r=>!r.skip),bad=active.filter(r=>r.start+length>1440||r.start<0),clashes=active.filter(r=>r.conflicts.length);
  function alternative(row){let best=null;for(let x=settings.start*60;x+length<=settings.end*60;x+=settings.snap||5){if(!conflicts(row.date,x).length&&(best===null||Math.abs(x-row.start)<Math.abs(best-row.start)))best=x;}if(best===null)setError('No free time within visible calendar hours.');else{setOverrides(o=>({...o,[row.date]:best}));setError('');}}
  function changeMonth(v){const d=new Date(month+'T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+v);setMonth(d.toISOString().slice(0,10))}
  const m=new Date(month+'T12:00:00Z'),lastOfMonth=new Date(Date.UTC(m.getUTCFullYear(),m.getUTCMonth()+1,0)).getUTCDate(),offset=(m.getUTCDay()-settings.first+7)%7;
  const width=Math.min(334,window.innerWidth-24),left=Math.max(12,Math.min(window.innerWidth-width-12,anchor?.x||window.innerWidth/2-width/2)),top=Math.max(12,Math.min(window.innerHeight-360,anchor?.y||60));
  async function submit(){if(!active.length||bad.length||pending||isFetching)return;if(clashes.length&&settings.conflict==='prevent'){setError('Resolve or skip overlapping dates first.');return;}if((clashes.length&&settings.conflict==='warn')||settings.paste){if(!window.confirm('Copy '+active.length+' block'+(active.length===1?'':'s')+'?'+(clashes.length?' '+clashes.length+' overlapping date(s).':'')))return;}
    setPending(true);try{await onCopy(block,active.map(r=>({block_date:r.date,start_minute:r.start})),settings.conflict==='allow'||clashes.length>0);onClose()}catch(e){setError(e.message)}finally{setPending(false)}}
  return createPortal(<section className="comp-theme-scope cd-dates cp-copy-v2 cp-real-copy" role="dialog" aria-label="Copy to date" style={{left,top,width,maxHeight:window.innerHeight-top-12}}><header><strong>Copy to date</strong><button type="button" aria-label="Close" onClick={onClose}>×</button></header><main className="cp-copy-config"><strong>{block.title} · {timeRange(block.start_minute,block.end_minute)}</strong><div className="cd-tabs">{['Dates','Range','Weekdays'].map(v=><button type="button" key={v} aria-pressed={v===mode} onClick={()=>{setMode(v);setOverrides({});setSkipped([]);setError('')}}>{v}</button>)}</div>
  {mode==='Dates'?<><div className="cd-row"><button aria-label="Previous month" onClick={()=>changeMonth(-1)}>‹</button><b>{m.toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'})}</b><button aria-label="Next month" onClick={()=>changeMonth(1)}>›</button></div><div className="cp-mini-date-grid">{Array.from({length:7},(_,i)=><small key={i}>{DOW_NAMES[(settings.first+i)%7]}</small>)}{Array.from({length:offset},(_,i)=><i key={'blank'+i}/>)}{Array.from({length:lastOfMonth},(_,i)=>{let date=month.slice(0,8)+String(i+1).padStart(2,'0');return <button key={date} aria-label={date} aria-pressed={picked.includes(date)} onClick={()=>setPicked(d=>d.includes(date)?d.filter(v=>v!==date):[...d,date])}>{i+1}</button>})}</div></>:<><div className="cf-pair"><label>From<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>Through<input type="date" value={through} onChange={e=>setThrough(e.target.value)}/></label></div>{mode==='Weekdays'&&<div className="cd-tabs">{DOW_NAMES.map((v,i)=><button key={v} aria-pressed={weekdays.includes(i)} onClick={()=>setWeekdays(a=>a.includes(i)?a.filter(x=>x!==i):[...a,i])}>{v}</button>)}</div>}</>}
  <label className="cd-row">Keep original time<input type="checkbox" checked={keep} onChange={e=>setKeep(e.target.checked)}/></label>{!keep&&<input aria-label="Copy start time" type="time" value={String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0')} onChange={e=>{const[h,m]=e.target.value.split(':').map(Number);setMinute(h*60+m);setOverrides({})}}/>}<small className="cp-copy-hint">Copy preserves the original block and does not carry over completed results.</small>
  {isFetching&&<small>Checking conflicts…</small>}{busyError&&<small role="alert">Could not preview conflicts; the server will still validate before copying.</small>}{rows.map(r=><div className="cp-copy-row" key={r.date}><span>{r.date} · {timeRange(r.start,r.start+length)}</span><button aria-pressed={r.skip} onClick={()=>setSkipped(x=>x.includes(r.date)?x.filter(d=>d!==r.date):[...x,r.date])}>{r.skip?'Restore':'Skip'}</button>{!!r.conflicts.length&&!r.skip&&<small className="cp-copy-conflict">Overlaps {r.conflicts[0].title}<button onClick={()=>alternative(r)}>Find free time</button></small>}</div>)}{error&&<small role="alert">{error}</small>}</main><footer><small>{active.length} selected · {clashes.length} conflicts</small><button disabled={!active.length||!!bad.length||pending||isFetching} onClick={submit}>{pending?'Copying…':'Copy '+active.length}</button></footer></section>,document.body);
}

function adjustedSections(block,target,strategy='balance',locked=[],manual=[]){
 const rows=block.segments||[],original=rows.map(r=>r.end_minute-r.start_minute),total=target.end-target.start,free=original.map((x,i)=>i).filter(i=>!locked.includes(i)&&!rows[i].locked);
 if(target.mode==='Move')return rows.map((r,i)=>({...r,start_minute:r.start_minute+target.start-block.start_minute,end_minute:r.end_minute+target.start-block.start_minute}));
 let durations=[...original];
 if(strategy==='manual'){durations=manual.map(Number);if(durations.length!==rows.length||durations.some((d,i)=>!Number.isInteger(d)||d<15||!free.includes(i)&&d!==original[i])||durations.reduce((a,b)=>a+b,0)!==total)return null;}
 else if(strategy==='last'){const i=rows.length-1;durations[i]+=total-(block.end_minute-block.start_minute);if(!free.includes(i)||durations[i]<15)return null;}
 else{
  let remainder=total-original.reduce((sum,x,i)=>sum+(free.includes(i)?0:x),0);
  if(remainder<free.length*15||!free.length&&remainder!==0)return null;
  let pool=[...free];
  while(pool.length){let weight=pool.reduce((acc,i)=>acc+original[i],0),small=pool.find(i=>remainder*original[i]/weight<15),index=small??pool[0];pool=pool.filter(i=>i!==index);let size=small!==undefined?15:Math.min(remainder-pool.length*15,Math.round(remainder*original[index]/weight));durations[index]=Math.max(15,size);remainder-=durations[index];}
 }
 let pos=target.start;return rows.map((r,i)=>{const start=pos;pos+=durations[i];return {...r,start_minute:start,end_minute:pos}});
}
function MoveResizeDialog({pending,onClose,onSave}){
 const {block,target}=pending,[scope,setScope]=useState('one'),[strategy,setStrategy]=useState('balance'),[locked,setLocked]=useState([]),[manual,setManual]=useState(()=>adjustedSections(block,target)?.map(r=>r.end_minute-r.start_minute)||[]),[error,setError]=useState(''),[saving,setSaving]=useState(false);
 const rows=adjustedSections(block,target,strategy,locked,manual);
 async function save(){if(!rows)return;setSaving(true);try{await onSave(block,target,rows,scope);onClose()}catch(e){setError(e.message)}finally{setSaving(false)}}
 return createPortal(<div className="comp-theme-scope comp-modal-backdrop" onClick={onClose}><section className="comp-modal-card cp-repeat-calendar cp-move-resize" role="dialog" aria-label={target.mode+' block'} onClick={e=>e.stopPropagation()}><strong>{target.mode} block</strong><p>{block.title}</p><small>{block.block_date} · {timeRange(block.start_minute,block.end_minute)} → {target.date} · {timeRange(target.start,target.end)}</small>{target.mode==='Resize'&&<><label>Resize strategy<select value={strategy} onChange={e=>setStrategy(e.target.value)}><option value="balance">Balance sections</option><option value="last">Adjust last activity</option><option value="manual">Set durations manually</option></select></label>{block.segments.map((seg,i)=><div className="cp-move-row" key={seg.segment_id}><span>{seg.title}</span>{strategy==='manual'?<input aria-label={seg.title+' duration'} type="number" min="15" disabled={locked.includes(i)||seg.locked} value={manual[i]??''} onChange={e=>setManual(p=>p.map((v,j)=>i===j?+e.target.value:v))}/>:<b>{rows?rows[i].end_minute-rows[i].start_minute:'—'} min</b>}<button title={locked.includes(i)?'Unlock duration':'Lock duration'} aria-pressed={locked.includes(i)} disabled={seg.locked} onClick={()=>setLocked(v=>v.includes(i)?v.filter(x=>x!==i):[...v,i])}>{locked.includes(i)||seg.locked?<Lock size={14}/>:<Unlock size={14}/>}</button></div>)}</>}{block.series_id&&<label>Repeat scope<select value={scope} onChange={e=>setScope(e.target.value)}><option value="one">This event</option><option value="next">This and following events</option><option value="all">All events</option></select></label>}{!rows&&<small role="alert">Each section must retain at least 15 minutes and fit the selected range.</small>}{error&&<small role="alert">{error}</small>}<div className="comp-modal-actions"><button onClick={onClose}>Cancel</button><button className="comp-btn-primary" disabled={!rows||saving} onClick={save}>{saving?'Saving…':target.mode==='Move'?'Move block':'Resize block'}</button></div></section></div>,document.body);
}
function RepeatDialog({block,onClose,onSubmit}){
 const [rule,setRule]=useState({mode:'day',interval:1,unit:'day',end:'count',count:3,days:null,until:''}),[pending,setPending]=useState(false),[error,setError]=useState('');const patch=x=>setRule(r=>({...r,...x})),days=rule.days??[new Date(block.block_date+'T12:00:00').getDay()];
 async function save(){setPending(true);try{await onSubmit(rule);onClose()}catch(e){setError(e.message)}finally{setPending(false)}}
 return createPortal(<div className="comp-theme-scope comp-modal-backdrop" onClick={onClose}><section className="comp-modal-card cp-repeat-calendar" role="dialog" aria-label="Repeat study block" onClick={e=>e.stopPropagation()}><strong>Repeat study block</strong><p>{block.title} · {block.block_date}</p><label>Repeat<select value={rule.mode} onChange={e=>patch({mode:e.target.value,days:null})}><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option><option value="custom">Custom</option></select></label>{rule.mode==='custom'&&<label>Every<input type="number" min="1" max="99" value={rule.interval} onChange={e=>patch({interval:+e.target.value})}/><select value={rule.unit} onChange={e=>patch({unit:e.target.value})}><option value="day">days</option><option value="week">weeks</option><option value="month">months</option></select></label>}{(rule.mode==='week'||rule.mode==='custom'&&rule.unit==='week')&&<div className="cd-tabs">{DOW_NAMES.map((d,i)=><button key={d} aria-pressed={days.includes(i)} onClick={()=>patch({days:days.includes(i)?days.filter(x=>x!==i):[...days,i]})}>{d}</button>)}</div>}<label>Ends<select value={rule.end} onChange={e=>patch({end:e.target.value})}><option value="count">After</option><option value="until">On date</option></select>{rule.end==='count'?<input type="number" min="2" max="366" value={rule.count} onChange={e=>patch({count:+e.target.value})}/>:<input type="date" value={rule.until} min={block.block_date} onChange={e=>patch({until:e.target.value})}/>}</label>{error&&<small role="alert">{error}</small>}<div className="comp-modal-actions"><button onClick={onClose}>Cancel</button><button className="comp-btn-primary" disabled={pending} onClick={save}>{pending?'Saving…':'Repeat'}</button></div></section></div>,document.body);
}
const DEFAULT_CALENDAR={snap:5,move:true,resize:true,delete:true,duplicate:false,paste:false,status:false,series:true,discard:true,bulk:true,conflict:'warn',density:60,busy:true,first:0,start:0,end:24,format:12,duration_study:60,duration_mock:60,duration_break:15,duration_analysis:30};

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
  const [editorDraft,setEditorDraft]=useState(null);
  const [lastPanel,setLastPanel]=useState('activity');
  const [hoverBlock,setHoverBlock]=useState(null);
  const [hoverPreview,setHoverPreview]=useState(null);
  const [cardMenu,setCardMenu]=useState(null),[copyPanel,setCopyPanel]=useState(null),[repeatBlock,setRepeatBlock]=useState(null),[deletePanel,setDeletePanel]=useState(null),[deleteScope,setDeleteScope]=useState('one');
  const [clipboard,setClipboard]=useState(null),[pasteSlot,setPasteSlot]=useState(null),[calendarToast,setCalendarToast]=useState(null),[selectedStatus,setSelectedStatus]=useState(null),[reschedulePanel,setReschedulePanel]=useState(null);
  const [rescheduleDate,setRescheduleDate]=useState(''),[rescheduleMinute,setRescheduleMinute]=useState(540);
  const pointerRef=useRef(null),focusedBlockRef=useRef(null),suppressClickRef=useRef(0),dragCleanupRef=useRef(null);
  const [movePreview,setMovePreview]=useState(null),[pendingMove,setPendingMove]=useState(null);
  const [bulkSelection,setBulkSelection]=useState([]),[bulkAction,setBulkAction]=useState(null),[bulkDate,setBulkDate]=useState(''),[bulkMinute,setBulkMinute]=useState(540);
  const [tool,setTool]=useState(null);
  const [searchTerm,setSearchTerm]=useState('');
  const [backlogDate,setBacklogDate]=useState(toIsoDate(new Date()));
  const [backlogTime,setBacklogTime]=useState('09:00');
  const [backlogForm,setBacklogForm]=useState(null),[backlogItem,setBacklogItem]=useState(null),[backlogError,setBacklogError]=useState('');
  const backlogDragRef=useRef(null);
  const [filterModes,setFilterModes]=useState([]);
  const [calendarFilters,setCalendarFilters]=useState({}),[filtersDraft,setFiltersDraft]=useState({});
  const [density,setDensity]=useState(60);
  const [calendarSettings,setCalendarSettings]=useState(DEFAULT_CALENDAR);
  const [settingsDraft,setSettingsDraft]=useState(DEFAULT_CALENDAR);
  const [settingsSection,setSettingsSection]=useState('Display & time');
  const displayStart=calendarSettings.start,displayEnd=calendarSettings.end,firstDay=calendarSettings.first,format=calendarSettings.format;
  const visibleHours=displayEnd-displayStart;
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
      const firstDow = (new Date(y, m, 1).getDay()-firstDay+7)%7;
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
    const dow = (selectedDate.getDay()-firstDay+7)%7;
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
  }, [selectedDate, viewMode, todayIso,firstDay]);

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
  const memberNames=new Map(plans.flatMap(p=>(p.members||[]).map(m=>[String(m.user_id),m.name||m.username||String(m.user_id)])));
  const filterDefinitions={
    'Activity type':{choices:[...new Set([...Object.keys(cardIcons),...allBlocks.flatMap(b=>b.segments.map(s=>s.mode))])].map(x=>[x,({study:'Study',mock:'Mock tests',break:'Breaks',analysis:'Analysis',custom:'Custom'})[x]||x]),value:s=>s.mode},
    Subject:{choices:[...new Map(allBlocks.flatMap(b=>b.segments.filter(s=>s.track?.subject_label||s.subject_id!=null||s.subject_name).map(s=>[String(s.track?.subject_label??s.subject_id??s.subject_name),s.track?.subject_label||s.subject_name||String(s.subject_id)])))],value:s=>String(s.track?.subject_label??s.subject_id??s.subject_name??'')},
    Status:{choices:[['scheduled','Scheduled'],['in_progress','In progress'],['partial','Partially completed'],['completed','Completed'],['skipped','Skipped'],['rescheduled','Rescheduled']],value:s=>s.track?.state_code||'scheduled'},
    Member:{choices:[...new Map(allBlocks.flatMap(b=>b.segments.map(s=>{const id=String(s.assignee??s.assignee_user_id??'unassigned');return [id,id==='unassigned'?'Unassigned':memberNames.get(id)||s.assignee_name||id]})))],value:s=>String(s.assignee??s.assignee_user_id??'unassigned')}
  };
  const effectiveFilters={...calendarFilters,...(!calendarFilters['Activity type']&&filterModes.length?{'Activity type':filterModes}:{})};
  const blocks=Object.values(effectiveFilters).some(v=>Array.isArray(v)&&v.length)?allBlocks.map(b=>({...b,segments:b.segments.filter(seg=>Object.entries(filterDefinitions).every(([k,d])=>!(effectiveFilters[k]?.length)||effectiveFilters[k].map(String).includes(String(d.value(seg)))))})).filter(b=>b.segments.length):allBlocks;
  const selectedBlock=allBlocks.find(b=>b.block_id===selectedBlockId);
  const {data:todayReport}=useQuery({
    queryKey:['companion-analytics',planId,todayIso,todayIso],
    queryFn:()=>apiFetch('/api/companion/analytics?start_date='+todayIso+'&end_date='+todayIso+(globalMode?'':'&plan_id='+planId)),
    enabled:!!planId
  });
  const summary=todayReport?.summary;

  const {data:prefs}=useQuery({queryKey:['companion-preferences'],queryFn:()=>apiFetch('/api/companion/preferences')});
  useEffect(()=>{if(prefs){setFilterModes(prefs.calendar_filters?.modes||[]);setCalendarFilters(prefs.calendar_filters||{});setDensity(prefs.calendar_settings?.density||60);setCalendarSettings({...DEFAULT_CALENDAR,...prefs.calendar_settings});}},[prefs]);
  async function updatePrefs(settings,filters){try{await apiFetch('/api/companion/preferences',{method:'PATCH',body:JSON.stringify({calendar_settings:settings,calendar_filters:filters})});queryClient.invalidateQueries({queryKey:['companion-preferences']});}catch(e){alert(e.message);}}
  const {data:analytics}=useQuery({queryKey:['companion-analytics',planId,queryStartDate,queryEndDate],queryFn:()=>apiFetch(`/api/companion/analytics?start_date=${queryStartDate}&end_date=${queryEndDate}${globalMode?'':'&plan_id='+planId}`),enabled:tool==='analysis'});
  const {data:backlog}=useQuery({queryKey:['companion-backlog',planId],queryFn:()=>apiFetch(`/api/companion/plans/${planId}/backlog`),enabled:!globalMode&&!!planId});
  const {data:history}=useQuery({queryKey:['companion-history',planId],queryFn:()=>apiFetch(`/api/companion/plans/${planId}/history`),enabled:!globalMode&&tool==='history'});
  async function scheduleItem(item,date=backlogDate,minute=null){
    const [h,m]=backlogTime.split(':').map(Number);const start=minute??h*60+m;const send=allow=>apiFetch(`/api/companion/plans/${planId}/backlog/${item.backlog_id}/schedule`,{method:'POST',body:JSON.stringify({block_date:date,start_minute:start,allow_overlap:allow})});
    try{let r;try{r=await send(calendarSettings.conflict==='allow')}catch(e){if(e.status===409&&/overlap|time conflict|conflict with/i.test(e.message)&&calendarSettings.conflict==='warn'&&window.confirm(e.message+' Continue?'))r=await send(true);else throw e;}invalidateCompanion(queryClient);queryClient.invalidateQueries({queryKey:['companion-backlog',planId]});setBacklogItem(null);setBacklogError('');notifyCalendar('Scheduled '+item.title,planId,r.change_id);}
    catch(e){setBacklogError(e.message);notifyCalendar(e.message);}
  }
  async function createBacklog(e){e.preventDefault();if(!backlogForm?.title.trim())return;try{await apiFetch('/api/companion/plans/'+encodeURIComponent(planId)+'/backlog',{method:'POST',body:JSON.stringify({title:backlogForm.title.trim(),mode:backlogForm.mode,duration_minutes:+backlogForm.duration,notes:backlogForm.notes||''})});queryClient.invalidateQueries({queryKey:['companion-backlog',planId]});setBacklogForm(null);setBacklogError('');}catch(e){setBacklogError(e.message)}}
  async function deleteBacklog(item){if(calendarSettings.delete&&!window.confirm('Delete '+item.title+'?'))return;try{await apiFetch('/api/companion/plans/'+encodeURIComponent(planId)+'/backlog/'+encodeURIComponent(item.backlog_id),{method:'DELETE'});queryClient.invalidateQueries({queryKey:['companion-backlog',planId]});}catch(e){notifyCalendar(e.message)}}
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
    const nowY = (nowMin / 60-displayStart) * SLOT_H;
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
    const firstDow = (new Date(y, m, 1).getDay()-firstDay+7)%7;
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
  }, [miniMonthDate, todayIso, selectedDate,firstDay]);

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
    } else if ((viewMode === 'week'||viewMode==='agenda')) {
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

  function openSide(tab){setLastPanel(tab);setActiveRailTab(tab);setRightCollapsed(false);setLeftCollapsed(tab==='editor'||tab==='activity');setHoverBlock(null);setHoverPreview(null);}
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
    if(editor&&calendarSettings.discard&&!window.confirm('Discard the current draft and start another block?')){setDragPreview(null);openSide('editor');return;}
    setEditorDraft({block_date:dateIso,start_minute:startMin,end_minute:endMin,title:'New Study Block',color:'green',segments:[{mode:'study',title:'Study',start_minute:startMin,end_minute:endMin}]});
    setDragPreview(null);
    setEditor({planId,date:dateIso,newBlock:true,start:startMin,end:endMin,key:'new-'+Date.now()});
    openSide('editor');
  }

  function openEditBlockModal(block,segmentId=null) {
    const role=block.my_role||myRole;
    if(!['owner','admin','editor'].includes(role))return;
    if(editor&&editor.blockId===block.block_id){openSide('editor');return;}
    if(editor&&calendarSettings.discard&&!window.confirm('Discard the current draft and edit another block?')){openSide('editor');return;}
    setDragPreview(null);setEditorDraft(block);
    setEditor({planId:block.plan_id||planId,date:block.block_date,start:block.start_minute,end:block.end_minute,blockId:block.block_id,segmentId,key:block.block_id+'-'+(segmentId||'full')+'-'+Date.now()});
    openSide('editor');
  }

  function closeBlockEditor(){setEditor(null);setEditorDraft(null);setDragPreview(null);setActiveRailTab(null);setRightCollapsed(true);setLeftCollapsed(false);}
  function onBlockSaved(){invalidateCompanion(queryClient);closeBlockEditor();}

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


  function notifyCalendar(text,planId,changeId=null){setCalendarToast({text,planId,changeId});}
  function openCardMenu(e,block,seg=null){e.preventDefault();e.stopPropagation();setHoverPreview(null);setCardMenu({block,seg,x:e.clientX||e.currentTarget.getBoundingClientRect().right,y:e.clientY||e.currentTarget.getBoundingClientRect().bottom});}
  async function copyToDestinations(block,destinations,allowOverlap=false,segmentId=null){
    const result=await apiFetch('/api/companion/blocks/'+encodeURIComponent(block.block_id)+'/copy',{method:'POST',body:JSON.stringify({destinations,allow_overlap:allowOverlap,segment_id:segmentId})});
    await invalidateCompanion(queryClient);notifyCalendar('Copied '+(result.block_ids?.length||destinations.length)+' block(s)',block.plan_id,result.change_id);return result;
  }
  async function copyAt(block,date,start,segmentId=null,operation='paste'){
    const source=segmentId?block.segments.find(s=>s.segment_id===segmentId):block,duration=source.end_minute-source.start_minute;if(start+duration>1440){notifyCalendar('Choose an earlier time to finish by midnight.');return false;}
    if(calendarSettings[operation]&&!window.confirm((operation==='duplicate'?'Duplicate':'Paste')+' '+(source.title||block.title)+' at '+fmtMinute(start,format)+'?'))return false;
    try{await copyToDestinations(block,[{block_date:date,start_minute:start}],calendarSettings.conflict==='allow',segmentId);return true;}catch(e){
      if(e.status===409&&/overlap|time conflict|conflict with/i.test(e.message)&&calendarSettings.conflict==='warn'&&window.confirm(e.message+' Continue?')){try{await copyToDestinations(block,[{block_date:date,start_minute:start}],true,segmentId);return true;}catch(err){notifyCalendar(err.message);return false;}}
      notifyCalendar(e.message);return false;
    }
  }
  function copySource(block,seg=null){if(!['owner','admin','editor'].includes(block.my_role||myRole))return;const source=seg||block;const metadata={block_id:block.block_id,plan_id:block.plan_id,title:block.title,start_minute:block.start_minute,end_minute:block.end_minute,segments:seg?[{segment_id:seg.segment_id,title:seg.title,start_minute:seg.start_minute,end_minute:seg.end_minute}]:[]};setClipboard({block:metadata,segmentId:seg?.segment_id||null,title:source.title||block.title,duration:source.end_minute-source.start_minute});setPasteSlot(null);setCardMenu(null);setCalendarToast(null);}
  function clearCopy(){setClipboard(null);setPasteSlot(null);setCardMenu(null);}
  async function pasteAt(slot){if(!clipboard||!slot)return;const ok=await copyAt(clipboard.block,slot.date,slot.start,clipboard.segmentId);if(ok)clearCopy();}
  async function duplicateBlock(block){setCardMenu(null);clearCopy();try{
    const duration=block.end_minute-block.start_minute;if(duration>(displayEnd-displayStart)*60)throw Error('Expand visible calendar hours to fit this block.');
    const until=datePlus(block.block_date,60),data=await apiFetch('/api/companion/plans/'+encodeURIComponent(block.plan_id)+'/blocks?start_date='+block.block_date+'&end_date='+until),occupied=[...(data.blocks||[]),...(data.busy_blocks||[])];
    for(const date of rangeDates(block.block_date,until)){let start=date===block.block_date?Math.max(displayStart*60,block.end_minute):displayStart*60;while(start+duration<=displayEnd*60){const conflict=occupied.find(b=>b.block_date===date&&b.start_minute<start+duration&&b.end_minute>start);if(!conflict){await copyAt(block,date,start,null,'duplicate');return;}start=conflict.end_minute;}}
    throw Error('No available slot found in the next 60 days.');
  }catch(e){notifyCalendar(e.message)}}
  async function lockBlock(block){setCardMenu(null);try{const result=await apiFetch('/api/companion/blocks/'+encodeURIComponent(block.block_id)+'/lock',{method:'PATCH',body:JSON.stringify({locked:!block.locked})});invalidateCompanion(queryClient);notifyCalendar(block.locked?'Unlocked block':'Locked block',block.plan_id,result.change_id)}catch(e){notifyCalendar(e.message)}}
  async function deleteBlockFromCalendar(block,scope='one'){setCardMenu(null);if(block.locked||block.segments.some(s=>s.locked)){notifyCalendar('Unlock protected activities first.');return;}if(!block.series_id&&scope==='one'&&calendarSettings.delete&&!window.confirm('Delete '+block.title+'?'))return;try{const r=await apiFetch('/api/companion/blocks/'+encodeURIComponent(block.block_id)+'?scope='+scope,{method:'DELETE'});invalidateCompanion(queryClient);setDeletePanel(null);notifyCalendar('Deleted '+block.title,block.plan_id,r.change_id)}catch(e){notifyCalendar(e.message)}}
  async function repeatExisting(block,recurrence){const send=allow=>apiFetch('/api/companion/blocks/'+encodeURIComponent(block.block_id)+'/repeat',{method:'POST',body:JSON.stringify({recurrence,expected_version:block.version,allow_overlap:allow})});let result;try{result=await send(calendarSettings.conflict==='allow')}catch(e){if(e.status===409&&/overlap|time conflict|conflict with/i.test(e.message)&&calendarSettings.conflict==='warn'&&window.confirm(e.message+' Continue?'))result=await send(true);else throw e;}invalidateCompanion(queryClient);notifyCalendar('Repeating block saved',block.plan_id,result.change_id);}
  function markActivity(block,seg){setCardMenu(null);setSelectedStatus(true);setSelectedBlockId(block.block_id);setSelectedSegment(seg.segment_id);openSide('activity');}
  function openReschedule(block,seg){setCardMenu(null);if(!['partial','skipped'].includes(seg.track?.state_code)){notifyCalendar('Only partially completed or skipped activities can be rescheduled. Mark the activity first.');return;}setRescheduleDate(todayIso>block.block_date?todayIso:datePlus(block.block_date,1));setRescheduleMinute(seg.start_minute);setReschedulePanel({block,seg});}
  async function rescheduleActivity(){
    const {block,seg}=reschedulePanel;try{const body={block_date:rescheduleDate,start_minute:rescheduleMinute,allow_overlap:calendarSettings.conflict==='allow'};const send=payload=>apiFetch('/api/companion/segments/'+encodeURIComponent(seg.segment_id)+'/reschedule',{method:'POST',body:JSON.stringify(payload)});let r;try{r=await send(body)}catch(e){if(e.status===409&&/overlap|time conflict|conflict with/i.test(e.message)&&calendarSettings.conflict==='warn'&&window.confirm(e.message+' Continue?'))r=await send({...body,allow_overlap:true});else throw e;}invalidateCompanion(queryClient);setReschedulePanel(null);notifyCalendar('Rescheduled '+seg.title,block.plan_id,r.change_id)}catch(e){notifyCalendar(e.message)}
  }
  function chooseActivity(menu,action){const rows=menu.block.segments||[];if(menu.seg)return action(menu.block,menu.seg);if(rows.length===1)return action(menu.block,rows[0]);setCardMenu({...menu,choose:action});}

  async function persistMove(block,target,rows,scope='one'){
    const segments=rows.map(r=>({segment_id:r.segment_id,template_row_uid:r.template_row_uid||null,mode:r.mode,title:r.title,start_minute:r.start_minute,end_minute:r.end_minute,mock_test_id:r.mock_test_id||null,question_config:r.question_config||null,notes:r.notes||'',subject_id:r.subject_id??null,activity_type:r.activity_type??null,linked_mock_segment_id:r.linked_mock_segment_id||null,auto_link:r.auto_link!==false,assignee:r.assignee??r.assignee_user_id??null}));
    const payload={title:block.title,block_date:target.date,start_minute:target.start,end_minute:target.end,color:block.color||'green',notes:block.notes||'',template_id:block.template_id||null,segments,expected_version:block.version,series_scope:scope};
    const send=allow=>apiFetch('/api/companion/blocks/'+encodeURIComponent(block.block_id),{method:'PUT',body:JSON.stringify({...payload,allow_overlap:allow})});
    let r;try{r=await send(calendarSettings.conflict==='allow')}catch(e){if(e.status===409&&/overlap|time conflict|conflict with/i.test(e.message)&&calendarSettings.conflict==='warn'&&window.confirm(e.message+' Continue?'))r=await send(true);else throw e}
    invalidateCompanion(queryClient);notifyCalendar(target.mode==='Move'?'Block moved':'Block resized',block.plan_id,r.change_id);setMovePreview(null);
  }
  function startBlockDrag(e,block,resize=null){
    if(clipboard||e.button!==0||block.locked||block.segments.some(s=>s.locked)||e.target.closest('button,input,select,textarea,a'))return;
    e.stopPropagation();const original=e.currentTarget.closest('.gcal-day-col'),originY=e.clientY,originX=e.clientX,originTop=original.getBoundingClientRect().top,duration=block.end_minute-block.start_minute,snap=calendarSettings.snap||5,copy=e.ctrlKey||e.metaKey;
    let moved=false,target=null,raf=0,lastPointer=null,scrollDirection=0,edgeSince=0;
    const compute=mv=>{
      const cols=[...original.parentElement.querySelectorAll('[data-grid-date]')],col=resize?original:cols.find(x=>{const r=x.getBoundingClientRect();return mv.clientX>=r.left&&mv.clientX<r.right;});if(!col){target=null;setMovePreview(null);return;}
      const rect=col.getBoundingClientRect(),delta=Math.round((mv.clientY-originY+originTop-rect.top)*60/SLOT_H/snap)*snap,min=block.segments.length*15;
      let start=block.start_minute,end=block.end_minute;
      if(resize==='start')start=Math.max(0,Math.min(start+delta,end-min));else if(resize==='end')end=Math.min(1440,Math.max(end+delta,start+min));else{start=Math.max(0,Math.min(1440-duration,start+delta));end=start+duration;}
      target={date:col.dataset.gridDate,start,end,mode:resize?'Resize':'Move'};setMovePreview({block,target,copy});
    };
    function move(mv){if(!moved&&Math.hypot(mv.clientX-originX,mv.clientY-originY)<5)return;moved=true;lastPointer={clientX:mv.clientX,clientY:mv.clientY};setHoverPreview(null);compute(mv);}
    function tick(now){raf=requestAnimationFrame(tick);if(!moved||!lastPointer)return;const b=calBodyRef.current,r=b?.getBoundingClientRect();if(!r)return;const y=lastPointer.clientY,dir=y<r.top+75?-1:y>r.bottom-42?1:0;if(dir!==scrollDirection){scrollDirection=dir;edgeSince=now;}if(!dir||now-edgeSince<160)return;const before=b.scrollTop;b.scrollTop+=dir*12;if(b.scrollTop!==before)compute(lastPointer);}
    function cleanup(){cancelAnimationFrame(raf);document.removeEventListener('mousemove',move);document.removeEventListener('mouseup',up);window.removeEventListener('blur',cancel);window.removeEventListener('keydown',escape);dragCleanupRef.current=null;}
    function cancel(){cleanup();setMovePreview(null);if(moved)suppressClickRef.current=Date.now()+250;}
    function escape(ev){if(ev.key==='Escape')cancel();}
    async function up(){cleanup();if(!moved||!target){setMovePreview(null);return;}suppressClickRef.current=Date.now()+350;if(target.start===block.start_minute&&target.end===block.end_minute&&target.date===block.block_date){setMovePreview(null);return;}
      if(copy&&!resize){await copyAt(block,target.date,target.start,null,'duplicate');setMovePreview(null);return;}const rows=adjustedSections(block,target);if(!rows){notifyCalendar('Section time is too short.');setMovePreview(null);return;}
      if(!block.series_id&&!calendarSettings[resize?'resize':'move']){try{await persistMove(block,target,rows)}catch(err){notifyCalendar(err.message);setMovePreview(null)}return;}setPendingMove({block,target});
    }
    dragCleanupRef.current?.();dragCleanupRef.current=cleanup;document.addEventListener('mousemove',move);document.addEventListener('mouseup',up);window.addEventListener('blur',cancel);window.addEventListener('keydown',escape);raf=requestAnimationFrame(tick);
  }
  useEffect(()=>()=>dragCleanupRef.current?.(),[]);

  function selectBulk(e,block){if(!(e.ctrlKey||e.metaKey)||Date.now()<suppressClickRef.current||e.target.closest('button,input,select,textarea,[role=dialog]')||!['owner','admin','editor'].includes(block.my_role||myRole))return;e.stopPropagation();e.preventDefault();clearCopy();setBulkAction(null);setBulkSelection(prev=>{if(prev.some(x=>x.block_id===block.block_id))return prev.filter(x=>x.block_id!==block.block_id);if(prev.length&&prev[0].plan_id!==block.plan_id){notifyCalendar('Select blocks from the same source plan for a bulk action.');return prev;}return [...prev,{block_id:block.block_id,plan_id:block.plan_id,version:block.version,title:block.title,block_date:block.block_date,start_minute:block.start_minute,end_minute:block.end_minute}]});}
  function clearBulk(){setBulkSelection([]);setBulkAction(null);}
  function openBulk(action){if(!bulkSelection.length)return;const first=[...bulkSelection].sort((a,b)=>a.block_date.localeCompare(b.block_date)||a.start_minute-b.start_minute)[0];setBulkDate(action==='copy'?datePlus(first.block_date,1):first.block_date);setBulkMinute(first.start_minute);setBulkAction(action);}
  async function executeBulk(action=bulkAction){if(!bulkSelection.length)return;const source=bulkSelection[0].plan_id,payload={action,block_ids:bulkSelection.map(b=>b.block_id),expected_versions:Object.fromEntries(bulkSelection.map(b=>[b.block_id,b.version])),...(action==='delete'?{}:{destination_date:bulkDate,start_minute:bulkMinute}),allow_overlap:calendarSettings.conflict==='allow'};
    if(action==='delete'&&calendarSettings.bulk&&!window.confirm('Delete '+bulkSelection.length+' selected blocks?'))return;
    if(action==='move'&&calendarSettings.move&&!window.confirm('Move '+bulkSelection.length+' selected blocks?'))return;
    if(action==='copy'&&calendarSettings.paste&&!window.confirm('Copy '+bulkSelection.length+' selected blocks?'))return;
    const send=body=>apiFetch('/api/companion/plans/'+encodeURIComponent(source)+'/bulk',{method:'POST',body:JSON.stringify(body)});try{let r;try{r=await send(payload)}catch(e){if(e.status===409&&/overlap|time conflict|conflict with/i.test(e.message)&&calendarSettings.conflict==='warn'&&window.confirm(e.message+' Continue?'))r=await send({...payload,allow_overlap:true});else throw e;}invalidateCompanion(queryClient);notifyCalendar(action[0].toUpperCase()+action.slice(1)+'d '+bulkSelection.length+' blocks',source,r.change_id);clearBulk();}catch(e){notifyCalendar(e.message)}
  }
  function pointPaste(e,date){const element=e.currentTarget;pointerRef.current={x:e.clientX,y:e.clientY,element,date};if(clipboard)setPasteSlot({date,start:snapAt(element,e.clientY,SLOT_H,displayStart,displayEnd,calendarSettings.snap||5)});}

  useEffect(()=>{
    const click=e=>{if(!e.target.closest('.cp-real-menu'))setCardMenu(null)};
    const key=e=>{if(e.key==='Escape'){clearCopy();clearBulk();setCopyPanel(null);setRepeatBlock(null);setDeletePanel(null);return;}if(e.target.closest('input,textarea,select,[contenteditable=true]')||!(e.ctrlKey||e.metaKey))return;
      if(e.key.toLowerCase()==='c'&&focusedBlockRef.current){e.preventDefault();copySource(focusedBlockRef.current);}
      if(e.key.toLowerCase()==='v'&&clipboard&&pasteSlot){e.preventDefault();pasteAt(pasteSlot);}
    };
    document.addEventListener('pointerdown',click);document.addEventListener('keydown',key);return()=>{document.removeEventListener('pointerdown',click);document.removeEventListener('keydown',key)};
  },[clipboard,pasteSlot,calendarSettings,editor]);
  useEffect(()=>{if(!clipboard)return;let raf=0,since=0,dir=0;
    function tick(now){raf=requestAnimationFrame(tick);const q=pointerRef.current,body=calBodyRef.current;if(!q||!body)return;const br=body.getBoundingClientRect(),head=body.querySelector('.gcal-header-row')?.getBoundingClientRect(),top=Math.max(br.top,head?.bottom||br.top);const next=q.y<top+42&&q.y>=top-2?-1:q.y>br.bottom-42&&q.y<=br.bottom+2?1:0;if(next!==dir){dir=next;since=now;}if(!dir||now-since<180)return;const before=body.scrollTop;body.scrollTop+=dir*12;if(before!==body.scrollTop)setPasteSlot({date:q.date,start:snapAt(q.element,q.y,SLOT_H,displayStart,displayEnd,calendarSettings.snap||5)});}
    raf=requestAnimationFrame(tick);return()=>cancelAnimationFrame(raf);
  },[clipboard,SLOT_H,displayStart,displayEnd,calendarSettings.snap]);
  useEffect(()=>{if(!calendarToast)return;const id=setTimeout(()=>setCalendarToast(null),6500);return()=>clearTimeout(id)},[calendarToast]);
  function handleColumnMouseDown(e, dayIso) {
    if (e.button !== 0) return;
    if(clipboard){e.preventDefault();e.stopPropagation();pasteAt({date:dayIso,start:snapAt(e.currentTarget,e.clientY,SLOT_H,displayStart,displayEnd,calendarSettings.snap||5)});return;}
    if(!editable||e.target.closest('.gcal-event-block, .cp-calendar-draft, .gcal-busy-block,button')) return;
    const col = e.currentTarget;
    const startY = e.clientY;
    const snapMin = (clientY) => {
      const raw = displayStart*60+((clientY - col.getBoundingClientRect().top) / SLOT_H) * 60;
      const snap = Math.max(1,Number(prefs?.calendar_settings?.snap)||5);
      return Math.max(displayStart*60, Math.min(displayEnd*60, Math.round(raw / snap) * snap));
    };
    const initialStart = Math.min(displayEnd*60-15, snapMin(startY));
    const defaultDuration=Math.max(15,Number(prefs?.calendar_settings?.duration_study)||60);
    let moved = false;
    let curStart = initialStart;
    let curEnd = Math.min(displayEnd*60, initialStart + defaultDuration);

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
      if (!moved) {
        openNewBlockModal(dayIso, initialStart, Math.min(displayEnd*60, initialStart + defaultDuration));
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
    setSelectedStatus(null);setSelectedBlockId(block.block_id);setSelectedSegment(target?.segment_id||null);openSide('activity');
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
  const nowTopPx = (nowMin / 60-displayStart) * SLOT_H;
  const hasTodayVisible = visibleDays.some((d) => d.today)&&nowMin>=displayStart*60&&nowMin<=displayEnd*60;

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
      if (!calendarSettings.busy&&!overlayPlanIds.has(b.plan_id)) return;
      if (!m.has(b.block_date)) m.set(b.block_date, []);
      m.get(b.block_date).push(b);
    });
    return m;
  }, [busyBlocks, overlayPlanIds,calendarSettings.busy]);

  return (
    <div className="comp-theme-scope gcal-shell cp-v16-calendar" style={{"--cp-slot":SLOT_H+"px"}}>
      {/* Top Bar */}
      <header className="cn">
        <div className="cn-brand">
          <button type="button" title="Toggle sidebar" aria-label="Toggle sidebar" onClick={()=>setLeftCollapsed(v=>!v)}><Menu size={18}/></button>
          <button type="button" title="All study plans" onClick={()=>navigate('/companion')}><span><CalendarDays size={18}/></span>Companion</button>
        </div>
        <div className="cn-date"><button type="button" className="cn-box" onClick={jumpToToday}>Today</button><button type="button" title="Previous" aria-label="Previous" onClick={()=>navigateDate(-1)}><ChevronLeft size={18}/></button><button type="button" title="Next" aria-label="Next" onClick={()=>navigateDate(1)}><ChevronRight size={18}/></button><strong>{headerTitle}</strong></div>
        <label className="cn-plan"><select aria-label="Switch plan" value={globalMode?'global':planId} onChange={e=>{if(editor&&!window.confirm('Discard the current draft?'))return;navigate(e.target.value==='global'?'/companion/global':'/companion/plan/'+encodeURIComponent(e.target.value));closeBlockEditor();}}><option value="global">Global Calendar</option>{plans.map(p=><option key={p.plan_id} value={p.plan_id}>{p.title}</option>)}</select><ChevronDown size={14}/></label>
        <div className="cn-right">
          <div className="cp-toolbar">
            {[['search',Search,'Search calendar'],['filters',ListFilter,'Calendar Filters'],['analysis',ChartNoAxesCombined,'Progress & analytics'],...(!globalMode?[['history',History,'Recent changes']]:[]),['settings',Settings,'Calendar Settings']].map(([id,Icon,label])=><button title={label} aria-label={label} aria-expanded={tool===id} key={id} onClick={e=>{e.stopPropagation();if(id==='settings')setSettingsDraft(calendarSettings);if(id==='filters')setFiltersDraft(effectiveFilters);setTool(tool===id?null:id);}}><Icon size={18}/></button>)}
            {tool&&<div className="cp-toolbar-popup" onClick={e=>e.stopPropagation()}>
              <header><strong>{{search:'Search calendar',settings:'Calendar Settings',filters:'Calendar Filters',analysis:'Progress & analytics',history:'Recent changes',backlog:'Unscheduled'}[tool]}</strong><button onClick={()=>setTool(null)}>×</button></header>
              {tool==='search'&&<><input aria-label="Search blocks and activities" placeholder="Search blocks, activities or notes" value={searchTerm} onChange={e=>setSearchTerm(e.target.value)}/>{allBlocks.filter(b=>searchTerm.trim()&&[b.title,...b.segments.map(x=>x.title)].some(t=>String(t).toLowerCase().includes(searchTerm.toLowerCase()))).map(b=><button key={b.block_id} onClick={()=>{setSelectedDate(new Date(b.block_date+'T12:00'));handleSegmentClick({stopPropagation(){}},b,null);setTool(null);}}>{b.title}</button>)}</>}
              {tool==='settings'&&<div className="cp-v16-settings">
                {['Display & time','Confirmations','Scheduling conflicts','Default activity durations'].map(title=><section key={title}><button className="pref-head" type="button" aria-expanded={settingsSection===title} onClick={()=>setSettingsSection(settingsSection===title?'':title)}>{title}<ChevronDown size={15}/></button>{settingsSection===title&&<>
                {title==='Display & time'&&<><strong>Display density</strong><div className="cf-scale">{[[40,'Compact'],[60,'Regular'],[90,'Spacious']].map(([v,label])=><button key={v} type="button" aria-pressed={settingsDraft.density===v} onClick={()=>setSettingsDraft(p=>({...p,density:v}))}>{label}</button>)}</div><label className="cf-toggle">Show busy times<input type="checkbox" checked={settingsDraft.busy} onChange={e=>setSettingsDraft(p=>({...p,busy:e.target.checked}))}/></label><small>Shade time reserved in other plans in Day and Week.</small><div className="cf-pair"><label>Start of week<select value={settingsDraft.first} onChange={e=>setSettingsDraft(p=>({...p,first:+e.target.value}))}><option value="0">Sunday</option><option value="1">Monday</option><option value="6">Saturday</option></select></label><label>Time format<select value={settingsDraft.format} onChange={e=>setSettingsDraft(p=>({...p,format:+e.target.value}))}><option value="12">12 hour</option><option value="24">24 hour</option></select></label></div><strong>Day & week hours</strong><div className="cf-pair"><label>From<select value={settingsDraft.start} onChange={e=>setSettingsDraft(p=>({...p,start:+e.target.value}))}>{Array.from({length:settingsDraft.end},(_,i)=><option key={i} value={i}>{fmtMinute(i*60,settingsDraft.format)}</option>)}</select></label><label>Until<select value={settingsDraft.end} onChange={e=>setSettingsDraft(p=>({...p,end:+e.target.value}))}>{Array.from({length:24-settingsDraft.start},(_,i)=>i+settingsDraft.start+1).map(i=><option key={i} value={i}>{i===24?'Midnight':fmtMinute(i*60,settingsDraft.format)}</option>)}</select></label></div><strong>Snap time</strong><div className="cf-scale">{[5,10,15,30,60].map(v=><button key={v} aria-pressed={settingsDraft.snap===v} onClick={()=>setSettingsDraft(p=>({...p,snap:v}))}>{v} min</button>)}</div></>}
                {title==='Confirmations'&&<><small>Ask before I…</small>{Object.entries({move:'Move a block',resize:'Resize a block',delete:'Delete a block',duplicate:'Duplicate a block',paste:'Paste a block',status:'Change activity status',series:'Modify recurring blocks',discard:'Discard unsaved changes',bulk:'Delete multiple blocks'}).map(([k,label])=><label className="cf-toggle" key={k}>{label}<input type="checkbox" checked={settingsDraft[k]} onChange={e=>setSettingsDraft(p=>({...p,[k]:e.target.checked}))}/></label>)}</>}
                {title==='Scheduling conflicts'&&<>{[['prevent','Prevent overlaps'],['warn','Warn before saving'],['allow','Allow overlaps']].map(([v,label])=><label key={v}><input type="radio" checked={settingsDraft.conflict===v} onChange={()=>setSettingsDraft(p=>({...p,conflict:v}))}/>{label}</label>)}</>}
                {title==='Default activity durations'&&<>{Object.entries(cardIcons).map(([mode,Icon])=><label className="cp-duration-setting" key={mode}><span><Icon size={15}/>{mode[0].toUpperCase()+mode.slice(1)}</span><select aria-label={mode+' default duration'} value={settingsDraft['duration_'+mode]} onChange={e=>setSettingsDraft(p=>({...p,['duration_'+mode]:+e.target.value}))}>{Array.from({length:94},(_,i)=>15+i*5).map(v=><option key={v} value={v}>{v} min</option>)}</select></label>)}</>}
                </>}</section>)}
                {!globalMode&&<button className="cf-share" onClick={()=>{setTool(null);toggleRailDrawer('friends');}}>Sharing settings</button>}
                <div className="cp-actions"><button onClick={()=>{setCalendarSettings(DEFAULT_CALENDAR);setDensity(DEFAULT_CALENDAR.density);updatePrefs(DEFAULT_CALENDAR,null);setTool(null);}}>Reset</button><button onClick={()=>{setCalendarSettings(settingsDraft);setDensity(settingsDraft.density);updatePrefs(settingsDraft,null);setTool(null);}}>Apply</button></div></div>}
              {tool==='filters'&&<div className="cp-v16-filters">{Object.entries(filterDefinitions).map(([k,d])=>{const selected=filtersDraft[k]||[];return <details key={k}><summary><span>{k}<small>{selected.length?selected.map(v=>d.choices.find(([id])=>String(id)===String(v))?.[1]||v).join(', '):({'Activity type':'All activities',Subject:'All subjects',Status:'All statuses',Member:'Everyone'})[k]}</small></span><ChevronDown size={15}/></summary>{d.choices.map(([id,label])=><label key={id}><input type="checkbox" checked={selected.map(String).includes(String(id))} onChange={()=>setFiltersDraft(p=>({...p,[k]:selected.includes(id)?selected.filter(v=>v!==id):[...selected,id]}))}/>{label}</label>)}</details>})}<div className="cp-actions"><button onClick={()=>{const reset={modes:[],'Activity type':[],Subject:[],Status:[],Member:[]};setCalendarFilters(reset);setFilterModes([]);updatePrefs(null,reset);setTool(null)}}>Reset</button><button onClick={()=>{const next={modes:[],...Object.fromEntries(Object.keys(filterDefinitions).map(k=>[k,filtersDraft[k]||[]]))};setCalendarFilters(next);setFilterModes([]);updatePrefs(null,next);setTool(null)}}>Apply</button></div></div>}
              {tool==='analysis'&&<><div className="cp-analytics-compact">{[['Planned',analytics?.summary?.planned+' min'],['Actual',analytics?.summary?.actual+' min'],['Completed',analytics?.summary?.complete],['Partial',analytics?.summary?.partial],['Skipped',analytics?.summary?.skipped],['Mocks',analytics?.summary?.mocks]].map(([k,v])=><div key={k}><small>{k}</small><strong>{analytics?v:'—'}</strong></div>)}</div><button className='cp-primary' onClick={()=>navigate('/companion/analytics?start='+queryStartDate+'&end='+queryEndDate+(globalMode?'':'&plan='+planId))}>Open Analysis</button></>}
              {tool==='history'&&<div className="cp-history-list">{(history?.changes||history?.history||[]).map(h=><div key={h.change_id}><span>{h.operation}</span><button onClick={()=>historyAction(h.change_id,'undo')}>Undo</button><button onClick={()=>historyAction(h.change_id,'redo')}>Redo</button></div>)}</div>}
              {tool==='backlog'&&<div><label>New date <input type='date' value={backlogDate} onChange={e=>setBacklogDate(e.target.value)}/></label><label>Time <input type='time' value={backlogTime} onChange={e=>setBacklogTime(e.target.value)}/></label>{(backlog?.items||[]).filter(b=>b.backlog_status==='pending').map(b=><div className='cp-backlog-row' key={b.backlog_id}><span>{b.title} · {b.duration_minutes}m</span><button onClick={()=>scheduleItem(b)}>Schedule</button></div>)}{!(backlog?.items||[]).some(b=>b.backlog_status==='pending')&&<small>No unscheduled activities</small>}</div>}
            </div>}
          </div>
          <label className="cn-box"><select aria-label="Calendar view" value={viewMode} onChange={e=>{setViewMode(e.target.value);if(e.target.value!=='month')requestAnimationFrame(()=>scrollToCurrentTime(false));}}>{['day','week','month','agenda'].map(v=><option key={v} value={v}>{v[0].toUpperCase()+v.slice(1)}</option>)}</select><ChevronDown size={14}/></label>
        </div>
      </header>

      <div className={`gcal-body${activeRailTab?' dock-open':''}`}>
        {/* Left Panel (Google Calendar style, collapsible) */}
        <aside className={`gcal-left${leftCollapsed ? ' collapsed' : ''}`} aria-hidden={leftCollapsed||undefined} inert={leftCollapsed||undefined}><div className="cp-v6-left-inner">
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
                      const duration=Math.max(15,Number(prefs?.calendar_settings?.duration_study)||60);const startM=Math.min(1440-duration,now.getHours()*60);
                      openNewBlockModal(toIsoDate(selectedDate), startM, startM+duration);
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
              {[...DOW_SHORT.slice(firstDay),...DOW_SHORT.slice(0,firstDay)].map((d, i) => (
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

          <CPGlobalTodayProgress plan={{global:globalMode,plan_id:planId,visiblePlanIds:plans.filter(p=>p.show_in_global!==false).map(p=>p.plan_id)}}
            stats={{complete:0,due:0,partial:0,mocks:0,...summary,miss:summary?.skipped||0}}
            bounds={{start:todayIso,end:todayIso}} navigate={navigate}/>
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
          {!globalMode&&<section className="cp-backlog-panel"><div className="cp-backlog-head"><strong>Unscheduled activities</strong>{editable&&<button title="Add unscheduled activity" onClick={()=>{setBacklogForm({title:'',mode:'study',duration:calendarSettings.duration_study,notes:''});setBacklogError('')}}>+</button>}</div>
            {backlogForm&&<form onSubmit={createBacklog} className="cp-backlog-form"><label>Title<input aria-label="Unscheduled activity title" value={backlogForm.title} onChange={e=>setBacklogForm(p=>({...p,title:e.target.value}))} required/></label><label>Type<select value={backlogForm.mode} onChange={e=>setBacklogForm(p=>({...p,mode:e.target.value,duration:calendarSettings['duration_'+e.target.value]||60}))}>{Object.keys(cardIcons).map(mode=><option key={mode} value={mode}>{mode[0].toUpperCase()+mode.slice(1)}</option>)}</select></label><label>Duration<input type="number" min="15" max="1440" value={backlogForm.duration} onChange={e=>setBacklogForm(p=>({...p,duration:+e.target.value}))}/></label><label>Notes<textarea value={backlogForm.notes} onChange={e=>setBacklogForm(p=>({...p,notes:e.target.value}))}/></label><div><button type="button" onClick={()=>setBacklogForm(null)}>Cancel</button><button type="submit">Add activity</button></div></form>}
            {(backlog?.items||[]).filter(item=>item.backlog_status==='pending').map(item=>{const Icon=cardIcons[item.mode]||BookOpen;return <article key={item.backlog_id} className="cp-backlog-card" draggable={editable} onDragStart={e=>{backlogDragRef.current=item;e.dataTransfer.setData('text/plain',String(item.backlog_id));e.dataTransfer.effectAllowed='move'}} onDragEnd={()=>{backlogDragRef.current=null;setDragPreview(null)}}><Icon size={15}/><div><b>{item.title}</b><small>{item.duration_minutes} min</small></div>{editable&&<><button title="Schedule" onClick={()=>{setBacklogItem(item);setBacklogDate(toIsoDate(selectedDate));setBacklogError('')}}>＋</button><button title="Delete unscheduled activity" onClick={()=>deleteBacklog(item)}><Trash2 size={13}/></button></>}</article>})}
            {!(backlog?.items||[]).some(item=>item.backlog_status==='pending')&&<small>No unscheduled activities</small>}
            {backlogItem&&<div className="cp-backlog-form"><label>Date<input type="date" value={backlogDate} onChange={e=>setBacklogDate(e.target.value)}/></label><label>Time<input type="time" value={backlogTime} onChange={e=>setBacklogTime(e.target.value)}/></label><div><button onClick={()=>setBacklogItem(null)}>Cancel</button><button onClick={()=>scheduleItem(backlogItem)}>Schedule</button></div></div>}{backlogError&&<small role="alert">{backlogError}</small>}
          </section>}
        </div></aside>

        {/* Center Calendar Surface */}
        <section className={`gcal-center${rightCollapsed ? ' rail-collapsed' : ''}`}>
          <div ref={calBodyRef} className="gcal-cal-body" onScroll={()=>setHoverPreview(null)}>
            {viewMode === 'agenda' ? <div className="cp-v16-agenda">{blocks.map(b=><button key={b.block_id} onClick={e=>handleSegmentClick(e,b,null)}><strong>{b.title}</strong><small>{b.block_date} · {timeRange(b.start_minute,b.end_minute)}</small></button>)}</div> : viewMode === 'month' ? (
              <>
                <div className="gcal-month-dow-row">
                  {[...DOW_NAMES.slice(firstDay),...DOW_NAMES.slice(0,firstDay)].map((d) => (
                    <div key={d} className="gcal-month-dow-cell">
                      {d}
                    </div>
                  ))}
                </div>
                <div className="gcal-month-grid">
                  {monthCells.map((cell) => {
                    const cellBlocks = (blocksByDate.get(cell.iso)||[]).flatMap(b=>(b.segments||[]).map(seg=>({b,seg}))).sort((a,b)=>a.seg.start_minute-b.seg.start_minute);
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
                        {cellBlocks.slice(0,3).map(({b,seg}) => (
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
                          ))}
                        {cellBlocks.length>3&&<button type="button" className="cp-v9-month-more">+{cellBlocks.length-3} more</button>}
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

                <div className={`gcal-grid-wrap ${viewMode}`} style={{height:visibleHours*SLOT_H}}>
                  <div className="gcal-time-gutter">
                    {Array.from({ length: visibleHours }, (_, h) =>
                      (
                        <div key={h} className="gcal-time-label with-tick">
                          <span>{fmtMinute((h+displayStart) * 60,format)}</span>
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
                    const dayBlocks = (blocksByDate.get(d.iso) || []).filter(block=>block.block_id!==editor?.blockId&&block.end_minute>displayStart*60&&block.start_minute<displayEnd*60);
                    const dayOverlay = (overlayByDate.get(d.iso) || []).filter(block=>block.end_minute>displayStart*60&&block.start_minute<displayEnd*60);
                    const laneMap=layoutLanes([...dayBlocks,...dayOverlay]);
                    const dayDraft=editorDraft?.block_date===d.iso&&editorDraft.end_minute>displayStart*60&&editorDraft.start_minute<displayEnd*60?editorDraft:null;
                    const showPreview = dragPreview && dragPreview.dayIso === d.iso && !dayDraft;

                    return (
                      <div
                        key={d.iso} data-grid-date={d.iso}
                        className={`gcal-day-col${d.today ? ' today-col' : ''}`}
                        onDragOver={e=>{const item=backlogDragRef.current;if(!editable||!item)return;e.preventDefault();e.dataTransfer.dropEffect='move';const start=snapAt(e.currentTarget,e.clientY,SLOT_H,displayStart,displayEnd,calendarSettings.snap||5);setDragPreview({dayIso:d.iso,startMin:start,endMin:Math.min(1440,start+item.duration_minutes)});}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))setDragPreview(null)}} onDrop={e=>{const item=backlogDragRef.current;if(!editable||!item)return;e.preventDefault();const start=snapAt(e.currentTarget,e.clientY,SLOT_H,displayStart,displayEnd,calendarSettings.snap||5);backlogDragRef.current=null;setDragPreview(null);scheduleItem(item,d.iso,start);}} onMouseDown={(e) => handleColumnMouseDown(e, d.iso)} onMouseMove={e=>pointPaste(e,d.iso)} onMouseLeave={()=>{if(pointerRef.current?.date===d.iso)pointerRef.current=null;if(clipboard)setPasteSlot(null);}} onContextMenu={e=>{if(clipboard){e.preventDefault();setCardMenu({paste:true,date:d.iso,start:snapAt(e.currentTarget,e.clientY,SLOT_H,displayStart,displayEnd,calendarSettings.snap||5),x:e.clientX,y:e.clientY})}}}
                      >
                        {Array.from({ length: visibleHours }, (_, h) => (
                          <div key={h} className={`gcal-hour-slot${editable ? '' : ' readonly'}`} />
                        ))}

                        {dayOverlay.map((ov) => {
                          const top = (Math.max(displayStart*60,ov.start_minute) / 60-displayStart) * SLOT_H + 2;
                          const height = Math.max(((Math.min(displayEnd*60,ov.end_minute) - Math.max(displayStart*60,ov.start_minute)) / 60) * SLOT_H - 4, 22);
                          return (
                            <div
                              key={ov.block_id}
                              className="gcal-busy-block"
                              style={{ top, height, left:laneMap.get(ov.block_id)?.lanes>1?'calc('+(100*laneMap.get(ov.block_id).lane/laneMap.get(ov.block_id).lanes)+'% + 1px)':4,right:laneMap.get(ov.block_id)?.lanes>1?'calc('+(100*(laneMap.get(ov.block_id).lanes-laneMap.get(ov.block_id).lane-1)/laneMap.get(ov.block_id).lanes)+'% + 1px)':4 }}
                              title={`${ov.plan_title}: ${ov.title}`}
                            >
                              {ov.plan_title}: {ov.title}
                            </div>
                          );
                        })}

                        {clipboard&&pasteSlot?.date===d.iso&&<div className="ghost714" aria-hidden="true" style={{top:(pasteSlot.start/60-displayStart)*SLOT_H,height:Math.max(9,Math.min(displayEnd*60-pasteSlot.start,clipboard.duration)*SLOT_H/60)}}><b>{clipboard.title}</b><div>{timeRange(pasteSlot.start,pasteSlot.start+clipboard.duration,format)}</div></div>}
                        {showPreview && (
                          <div
                            className="gcal-drag-preview"
                            style={{
                              top: (dragPreview.startMin / 60-displayStart) * SLOT_H + 1,
                              height: Math.max(((dragPreview.endMin - dragPreview.startMin) / 60) * SLOT_H - 2, 20),
                            }}
                          >
                            {fmtMinute(dragPreview.startMin)} – {fmtMinute(dragPreview.endMin)}
                          </div>
                        )}

                        {movePreview?.target.date===d.iso&&<div className="ghost714 move-preview" aria-hidden="true" style={{top:(Math.max(displayStart*60,movePreview.target.start)/60-displayStart)*SLOT_H,height:Math.max(9,(Math.min(displayEnd*60,movePreview.target.end)-Math.max(displayStart*60,movePreview.target.start))*SLOT_H/60)}}><b>{movePreview.copy?'Copy':movePreview.target.mode} · {movePreview.block.title}</b><div>{timeRange(movePreview.target.start,movePreview.target.end,format)}</div></div>}
                        {dayDraft && <div className={'cp-calendar-draft gcal-event-block color-'+(dayDraft.color||'green')+(dayDraft.hasConflict?' draft-conflict':'')} style={{top:(Math.max(displayStart*60,dayDraft.start_minute)/60-displayStart)*SLOT_H+1,height:Math.max(9,(Math.min(displayEnd*60,dayDraft.end_minute)-Math.max(displayStart*60,dayDraft.start_minute))*SLOT_H/60-2)}} onMouseDown={e=>e.stopPropagation()}><CalendarCardContents format={format} block={dayDraft} height={(dayDraft.end_minute-dayDraft.start_minute)*SLOT_H/60} draft/></div>}
                        {dayBlocks.map((block) => {
                          const occupied=[...dayBlocks,...dayOverlay];
                          const base=cpCardGeometry(block,occupied,displayStart,displayEnd,SLOT_H);
                          let {top,height}=base;
                          if(!activeRailTab && hoverPreview===block.block_id){
                            const bounds=occupied.filter(x=>x.block_id!==block.block_id)
                              .map(x=>cpCardGeometry(x,occupied,displayStart,displayEnd,SLOT_H));
                            const above=Math.max(0,...bounds.filter(x=>x.top<top).map(x=>x.top+x.height+4));
                            const below=Math.min((displayEnd-displayStart)*SLOT_H,...bounds.filter(x=>x.top>=top).map(x=>x.top-4));
                            const needed=(globalMode?48:35)+31*(block.segments?.length||1);
                            const extra=Math.max(0,needed-height);
                            const down=Math.min(extra,Math.max(0,below-top-height));
                            const up=Math.min(extra-down,Math.max(0,top-above));
                            top-=up;
                            height+=down+up;
                          }
                          const {lane,lanes}=laneMap.get(block.block_id)||{lane:0,lanes:1};
                          const sourceBlock=allBlocks.find(b=>b.block_id===block.block_id)||block;
                          const canEdit=editable||globalMode&&['owner','admin','editor'].includes(sourceBlock.my_role);
                          return <div key={block.block_id} tabIndex={0} data-cp-expanded={height>base.height||base.expanded||undefined} className={`gcal-event-block cp-v6-card color-${block.color||'green'}`} data-group-selected={bulkSelection.some(x=>x.block_id===block.block_id)||undefined} onClickCapture={e=>selectBulk(e,sourceBlock)} style={{top,height,left:lanes>1?'calc('+(100*lane/lanes)+'% + 1px)':4,right:lanes>1?'calc('+(100*(lanes-lane-1)/lanes)+'% + 1px)':4}} title={block.title+' · '+fmtMinute(block.start_minute)+' – '+fmtMinute(block.end_minute)} onClick={e=>{if(clipboard||Date.now()<suppressClickRef.current){e.stopPropagation();return;}handleSegmentClick(e,sourceBlock,null)}} onKeyDown={e=>{if(e.key==='Enter')handleSegmentClick(e,sourceBlock,null);}} onMouseDown={e=>{if(!clipboard){e.stopPropagation();if(canEdit)startBlockDrag(e,sourceBlock)}}} onContextMenu={canEdit?e=>openCardMenu(e,sourceBlock):undefined} onMouseEnter={e=>{focusedBlockRef.current=sourceBlock;if(!clipboard&&!activeRailTab)setHoverPreview(block.block_id)}} onMouseLeave={()=>{setHoverPreview(null);if(focusedBlockRef.current===sourceBlock)focusedBlockRef.current=null}} onFocus={e=>{focusedBlockRef.current=sourceBlock;if(!activeRailTab)setHoverPreview(block.block_id)}} onBlur={()=>{setHoverPreview(null);if(focusedBlockRef.current===sourceBlock)focusedBlockRef.current=null}}>
                            {canEdit&&!block.locked&&!block.segments.some(s=>s.locked)&&<><span className="grid-resize upper" title="Resize start" onMouseDown={e=>startBlockDrag(e,sourceBlock,'start')} onClick={e=>e.stopPropagation()}/><span className="grid-resize lower" title="Resize end" onMouseDown={e=>startBlockDrag(e,sourceBlock,'end')} onClick={e=>e.stopPropagation()}/></>}
                            <CalendarCardContents format={format} block={block} height={height} source={globalMode?block.plan_title:null} onSegment={(e,seg)=>{if(Date.now()<suppressClickRef.current||clipboard){e.stopPropagation();return;}handleSegmentClick(e,sourceBlock,seg)}} onEdit={canEdit?()=>openEditBlockModal(sourceBlock):null} onMenu={e=>openCardMenu(e,sourceBlock)}/>
                          </div>;
                        })}

                        {d.today && hasTodayVisible && (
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

        {(activeRailTab||editor||selectedBlock)&&<button className={`cp-edge-tab ${activeRailTab?"cp-edge-open":""}`} title={activeRailTab?"Collapse panel":"Restore panel"} onClick={toggleRightRail}>{activeRailTab?"›":"‹"}</button>}
        {/* Right Slide-Out Tool Drawer */}
        <aside className={`gcal-rail-drawer${activeRailTab ? ' open' : ''}`}>
          <div className="gcal-rail-drawer-inner">
            {editor&&<div style={{display:activeRailTab==='editor'?'flex':'none',flexDirection:'column',minHeight:0,flex:1}}><CompanionV16BlockEditor key={editor.key} planId={editor.planId} date={editor.date} start={editor.start} end={editor.end} blockId={editor.blockId} segmentId={editor.segmentId} globalMode={globalMode} onDraftChange={setEditorDraft} onClose={closeBlockEditor} onSaved={onBlockSaved}/></div>}
            {activeRailTab==='activity'&&selectedBlock&&<CompanionBlockDetails key={selectedBlockId+':'+selectedSegment+':'+selectedStatus} block={selectedBlock} initialStatus={selectedStatus} initialSegment={selectedSegment} role={selectedBlock.my_role||myRole} now={now} allBlocks={allBlocks} onClose={()=>{setActiveRailTab(null);setSelectedBlockId(null);setSelectedSegment(null);setRightCollapsed(true);setLeftCollapsed(false);}} onEdit={(b,id)=>openEditBlockModal(b,id)}/>}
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
                const duration=Math.max(15,Number(prefs?.calendar_settings?.duration_study)||60);const startM=Math.min(1440-duration,now.getHours()*60);
                openNewBlockModal(toIsoDate(selectedDate), startM, startM+duration);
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


      {bulkSelection.length>0&&createPortal(<div className="comp-theme-scope multiCard cp-real-bulk" role="group" aria-label="Selected blocks"><div><strong>{bulkSelection.length} selected</strong><button onClick={()=>openBulk('move')}>Move</button><button onClick={()=>openBulk('copy')}>Copy</button><button className="red" onClick={()=>executeBulk('delete')}>Delete</button><button onClick={clearBulk}>Clear</button></div>{bulkAction&&<><small>Start of first block · Other blocks keep their spacing</small><div><input aria-label="Destination date" type="date" value={bulkDate} onChange={e=>setBulkDate(e.target.value)}/><input aria-label="Destination time" type="time" value={String(Math.floor(bulkMinute/60)).padStart(2,'0')+':'+String(bulkMinute%60).padStart(2,'0')} onChange={e=>{const[h,m]=e.target.value.split(':').map(Number);setBulkMinute(h*60+m)}}/><button className="mcApply" onClick={()=>executeBulk()}>{bulkAction==='move'?'Move':'Copy'} {bulkSelection.length} blocks</button></div></>}</div>,document.body)}
      {cardMenu&&createPortal(<div className="comp-theme-scope a714 cp-real-menu" role="menu" style={{left:Math.max(8,Math.min(window.innerWidth-246,cardMenu.x)),top:Math.max(8,Math.min(window.innerHeight-420,cardMenu.y))}} onClick={e=>e.stopPropagation()}>
        {cardMenu.paste?<button onClick={()=>pasteAt({date:cardMenu.date,start:cardMenu.start})}><Clipboard size={16}/><span>Paste at {fmtMinute(cardMenu.start,format)}</span><small>Ctrl+V</small></button>:cardMenu.choose?<><strong>Choose activity</strong>{cardMenu.block.segments.map(seg=><button key={seg.segment_id} onClick={()=>cardMenu.choose(cardMenu.block,seg)}><span>{seg.title}</span></button>)}</>:<>
          <strong>{cardMenu.block.title}</strong><button onClick={()=>lockBlock(cardMenu.block)}>{cardMenu.block.locked?<Unlock size={16}/>:<Lock size={16}/>}<span>{cardMenu.block.locked?'Unlock block':'Lock block'}</span></button>
          {!cardMenu.block.locked&&<button onClick={()=>{setCardMenu(null);openEditBlockModal(cardMenu.block);}}><Pencil size={16}/><span>Edit block</span></button>}
          <button onClick={()=>duplicateBlock(cardMenu.block)}><Copy size={16}/><span>Duplicate</span></button>
          <button onClick={()=>{setCopyPanel(cardMenu);setCardMenu(null);clearCopy();}}><CalendarDays size={16}/><span>Copy to date</span></button>
          <button onClick={()=>copySource(cardMenu.block)}><Copy size={16}/><span>Copy block</span><small>Ctrl+C</small></button>
          {cardMenu.block.segments.length>1&&<button onClick={()=>chooseActivity(cardMenu,copySource)}><Clipboard size={16}/><span>Copy activity</span></button>}
          {!cardMenu.block.locked&&!cardMenu.block.series_id&&<button onClick={()=>{setRepeatBlock(cardMenu.block);setCardMenu(null);}}><Repeat size={16}/><span>Repeat</span></button>}
          {!cardMenu.block.locked&&<><button onClick={()=>chooseActivity(cardMenu,markActivity)}><CheckCircle size={16}/><span>Mark as…</span></button><button onClick={()=>chooseActivity(cardMenu,openReschedule)}><MoveRight size={16}/><span>Reschedule</span></button><button className="red" onClick={()=>{if(cardMenu.block.series_id){setDeletePanel(cardMenu.block);setDeleteScope('one');setCardMenu(null)}else deleteBlockFromCalendar(cardMenu.block)}}><Trash2 size={16}/><span>Delete block</span></button></>}
        </>}
      </div>,document.body)}
      {clipboard&&createPortal(<div className="comp-theme-scope toast714 placement714" role="status"><span>{clipboard.segmentId?'Activity':'Block'} copied · Click a time slot to paste · Esc to cancel</span><button onClick={clearCopy}>Cancel</button></div>,document.body)}
      {!clipboard&&calendarToast&&createPortal(<div className="comp-theme-scope toast714" role="status"><span>{calendarToast.text}</span>{calendarToast.changeId&&<button onClick={async()=>{try{await apiFetch('/api/companion/plans/'+encodeURIComponent(calendarToast.planId)+'/history/'+encodeURIComponent(calendarToast.changeId)+'/undo',{method:'POST'});invalidateCompanion(queryClient);setCalendarToast(null);}catch(e){notifyCalendar(e.message)}}}>Undo</button>}</div>,document.body)}
      {copyPanel&&<CopyDatesPanel block={copyPanel.block} anchor={copyPanel} settings={calendarSettings} onClose={()=>setCopyPanel(null)} onCopy={copyToDestinations}/>}
      {pendingMove&&<MoveResizeDialog pending={pendingMove} onClose={()=>{setPendingMove(null);setMovePreview(null)}} onSave={persistMove}/> }
      {repeatBlock&&<RepeatDialog block={repeatBlock} onClose={()=>setRepeatBlock(null)} onSubmit={rule=>repeatExisting(repeatBlock,rule)}/>}
      {deletePanel&&createPortal(<div className="comp-theme-scope comp-modal-backdrop" onClick={()=>setDeletePanel(null)}><section className="comp-modal-card cp-repeat-calendar" role="dialog" aria-label="Delete repeating block" onClick={e=>e.stopPropagation()}><strong>Delete repeating block</strong><p>{deletePanel.title} · {deletePanel.block_date}</p><label>Repeat scope<select value={deleteScope} onChange={e=>setDeleteScope(e.target.value)}><option value="one">This event</option><option value="next">This and following events</option><option value="all">All events</option></select></label><div className="comp-modal-actions"><button onClick={()=>setDeletePanel(null)}>Cancel</button><button className="comp-btn-danger" onClick={()=>deleteBlockFromCalendar(deletePanel,deleteScope)}>Delete</button></div></section></div>,document.body)}
      {reschedulePanel&&createPortal(<div className="comp-theme-scope comp-modal-backdrop" onClick={()=>setReschedulePanel(null)}><section className="comp-modal-card cp-repeat-calendar" role="dialog" aria-label="Reschedule activity" onClick={e=>e.stopPropagation()}><strong>Reschedule activity</strong><p>{reschedulePanel.seg.title}</p><label>New date<input type="date" value={rescheduleDate} onChange={e=>setRescheduleDate(e.target.value)}/></label><label>New time<input type="time" value={String(Math.floor(rescheduleMinute/60)).padStart(2,'0')+':'+String(rescheduleMinute%60).padStart(2,'0')} onChange={e=>{const[h,m]=e.target.value.split(':').map(Number);setRescheduleMinute(h*60+m)}}/></label><div className="comp-modal-actions"><button onClick={()=>setReschedulePanel(null)}>Cancel</button><button className="comp-btn-primary" onClick={rescheduleActivity}>Reschedule</button></div></section></div>,document.body)}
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
