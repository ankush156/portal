import {rangeOptions} from '../lib/companionCalendar';
import {editorKey, rememberDraft, recoverDraft, forgetDraft} from '../lib/companionDraftRecovery';
import * as React from 'react'
import * as runtime from 'react/jsx-runtime'
import {useImperativeHandle,useEffect,useMemo,useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {ArrowLeft,BookOpen,Check,ChevronDown,ClipboardList,Coffee,GripVertical,Layers,Plus,Save,Bookmark,TriangleAlert,Settings,Trash2,X,ChartColumn} from 'lucide-react';
import {apiFetch} from '../lib/api';
import '../styles/companion-v16-block-editor.css';

const MODE={study:'Study Session',mock:'Mock Test',break:'Break',analysis:'Analysis'};
const SHORT={study:'Study',mock:'Mock test',break:'Break',analysis:'Analysis'};
const COLORS={green:'#d8fbe9',blue:'#cde5ff',purple:'#e6ddff',amber:'#ffe5c4',rose:'#ffd6df',yellow:'#fff2b9'};
const DEFAULTS={study:60,mock:60,break:15,analysis:30};
const uid=()=>globalThis.crypto?.randomUUID?.()||'draft-'+Math.random().toString(36).slice(2);
const duration=r=>r.end_minute-r.start_minute;
const isoDate=d=>typeof d==='string'?d.slice(0,10):[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const time=m=>{let h=Math.floor(m/60)%24;return `${h%12||12}:${String(m%60).padStart(2,'0')} ${h>=12?'PM':'AM'}`;};
const titleOf=r=>r.title||(r.mode==='study'?'Study session':SHORT[r.mode])||'Study session';
const emptyConfig=()=>({batches:[],total:0});
const blankRow=(start,end)=>({uid:uid(),_default:true,mode:'study',title:'',start_minute:start,end_minute:end,notes:'',question_config:null});
const valid=(rows,start,end)=>rows.length>0&&rows.length<=20&&rows[0].start_minute===start&&rows.at(-1).end_minute===end&&rows.every((r,i)=>duration(r)>=15&&(!i||rows[i-1].end_minute===r.start_minute));
export function fixedAllocate(rows,index,wanted,start,end,snap=15){
 const total=end-start,n=rows.length;if(!n||n>20||index<0||index>=n||total<n*15||rows.some(r=>r.locked))return null;
 const target=n===1?total:Math.min(Math.max(15,Math.round(+wanted||15)),total-(n-1)*15);
 const weights=rows.map((r,i)=>i===index?0:Math.max(0,duration(r)-15));const weight=weights.reduce((a,b)=>a+b,0),rest=total-target-(n-1)*15;let distributed=0,cumulative=0,pos=start,left=n-1;const step=Math.max(1,Math.min(15,+snap||15));
 return rows.map((r,i)=>{let len;if(i===index)len=target;else{left--;cumulative+=weight?weights[i]/weight:1/(n-1);let next=left?Math.max(distributed,Math.min(rest,Math.round(rest*cumulative/step)*step)):rest;len=15+next-distributed;distributed=next;}let next={...r,start_minute:pos,end_minute:pos+len};pos+=len;return next});
}
export function resizeFixed(rows,start,end){if(end-start<rows.length*15||rows.some(r=>r.locked))return null;const oldLen=rows.at(-1).end_minute-rows[0].start_minute;let pos=start;return rows.map((r,i)=>{let e=i===rows.length-1?end:Math.max(pos+15,Math.min(end-(rows.length-i-1)*15,start+Math.round((r.end_minute-rows[0].start_minute)*(end-start)/oldLen/15)*15));const next={...r,start_minute:pos,end_minute:e};pos=e;return next})}
const makeDraft=(planId,date,start,end)=>({plan_id:planId==='global'?'':planId||'',block_date:date||isoDate(new Date()),start_minute:start??540,end_minute:end??600,title:'',color:'green',notes:'',segments:[blankRow(start??540,end??600)]});
const initialRepeat={mode:'none',interval:1,unit:'day',end:'count',count:3,days:null,until:''};
const cleanConfig=seg=>seg.question_config||emptyConfig();
const totalFor=cfg=>(cfg?.batches||[]).reduce((s,b)=>s+(+b.count||0),0)+(cfg?.revision?.enabled?(+cfg.revision.count||0):0);

function RepeatControl({date,rule,set,series,scope,setScope,editing=false}){
 const patch=x=>set({...rule,...x}),days=rule.days??[new Date(date+'T12:00:00').getDay()];
 if(series)return <div className="sr-wrap"><label>Repeat<select value={scope} onChange={e=>setScope(e.target.value)}><option value="one">This event</option><option value="next">This and following events</option><option value="all">All events</option></select></label></div>;
 return <div className="sr-wrap"><label>Repeat<select disabled={editing} value={rule.mode} onChange={e=>patch({mode:e.target.value,days:null})}><option value="none">Does not repeat</option><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option><option value="custom">Custom</option></select></label>{rule.mode==='custom'&&<label>Every<input type="number" min="1" max="99" value={rule.interval} onChange={e=>patch({interval:+e.target.value})}/><select value={rule.unit} onChange={e=>patch({unit:e.target.value})}><option value="day">days</option><option value="week">weeks</option><option value="month">months</option></select></label>}{(rule.mode==='week'||rule.mode==='custom'&&rule.unit==='week')&&<div className="sr-days">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((d,i)=><button type="button" key={d} aria-pressed={days.includes(i)} onClick={()=>patch({days:days.includes(i)?days.filter(x=>x!==i):[...days,i]})}>{d}</button>)}</div>}{rule.mode!=='none'&&<label>Ends<select value={rule.end} onChange={e=>patch({end:e.target.value})}><option value="count">After</option><option value="until">On date</option></select>{rule.end==='count'?<><input type="number" min="2" max="366" value={rule.count} onChange={e=>patch({count:+e.target.value})}/>occurrences</>:<input type="date" min={date} value={rule.until} onChange={e=>patch({until:e.target.value})}/>}</label>}</div>
}

function CPExistingMockPicker({
  draft,
  onChange,
  mocks: Uy
}) {
  const selected = Uy.find(m => m.mock_test_id === draft.mock_test_id);
  const [subject, setSubject] = (0, React.useState)(selected?.subject_name || "all"),
    [category, setCategory] = (0, React.useState)("all"),
    [query, setQuery] = (0, React.useState)("");
  (0, React.useEffect)(() => {
    if (selected) {
      setSubject(s => s === "all" || s === selected.subject_name ? s : selected.subject_name);
      setCategory(c => c === "all" || c === selected.category ? c : "all");
    }
  }, [draft.mock_test_id]);
  const source = Uy.filter(m => subject === "all" || m.subject_name === subject),
    cats = [...new Set(source.map(m => m.category))].sort(),
    matches = source.filter(m => (category === "all" || m.category === category) && m.mock_name.toLowerCase().includes(query.trim().toLowerCase()));
  const clear = () => {
    if (selected) onChange({
      kind: "existing",
      mock_test_id: "",
      count: 1
    });
  };
  const g = categoryValue => {
    setCategory(categoryValue);
    if (selected && categoryValue !== "all" && selected.category !== categoryValue) clear();
  };
  return (0, runtime.jsxs)("div", {
    className: "cp-mock-picker",
    children: [(0, runtime.jsx)("div", {
      className: "comp-row-2 cp-v4-fields",
      children: [["Subject", (0, runtime.jsx)("select", {
        value: subject,
        onChange: e => {
          let v = e.target.value;
          setSubject(v);
          setCategory("all");
          if (selected && v !== "all" && v !== selected.subject_name) clear();
        },
        children: ["all", ...new Set(Uy.map(m => m.subject_name))].map(v => (0, runtime.jsx)("option", {
          value: v,
          children: v === "all" ? "All subjects" : v
        }, v))
      })], ["Category", (0, runtime.jsx)("select", {
        value: category,
        onChange: e => g(e.target.value),
        children: ["all", ...cats].map(v => (0, runtime.jsx)("option", {
          value: v,
          children: v === "all" ? "All categories" : v
        }, v))
      })]].map(([label, control]) => (0, runtime.jsx)("div", {
        className: "comp-field",
        children: (0, runtime.jsxs)("label", {
          children: [label, control]
        })
      }, label))
    }), (0, runtime.jsx)("div", {
      className: "comp-field",
      children: (0, runtime.jsxs)("label", {
        children: ["Search mock by name", (0, runtime.jsx)("input", {
          type: "search",
          placeholder: "Search mock name…",
          value: query,
          onChange: e => setQuery(e.target.value)
        })]
      })
    }), (0, runtime.jsx)("div", {
      className: "cp-mock-catalog",
      children: matches.length ? [...new Set(matches.map(m => m.category))].sort().map(cat => (0, runtime.jsxs)("section", {
        children: [(0, runtime.jsx)("div", {
          className: "cp-mock-category",
          children: cat
        }), ...matches.filter(m => m.category === cat).map(m => (0, runtime.jsxs)("button", {
          type: "button",
          className: "cp-mock-row " + (m.mock_test_id === draft.mock_test_id ? "active" : ""),
          "aria-pressed": m.mock_test_id === draft.mock_test_id,
          onClick: () => onChange({
            mock_test_id: m.mock_test_id,
            count: Math.min(Math.max(Number(draft.count) || 1, 1), m.total_questions)
          }),
          children: [(0, runtime.jsxs)("span", {
            children: [(0, runtime.jsx)("strong", {
              children: m.mock_name
            }), subject === "all" && (0, runtime.jsx)("small", {
              children: m.subject_name
            })]
          }), (0, runtime.jsxs)("b", {
            children: [m.total_questions, " Q", m.mock_test_id === draft.mock_test_id ? " ✓" : ""]
          })]
        }, m.mock_test_id))]
      }, cat)) : (0, runtime.jsx)("small", {
        children: "No matching mocks."
      })
    }), selected && (0, runtime.jsxs)("small", {
      className: "cp-mock-selection",
      children: ["Selected: ", (0, runtime.jsx)("strong", {
        children: selected.mock_name
      }), " · ", selected.total_questions, " Q"]
    })]
  });
}
function CPConfigMockHeader({
  index,
  start,
  end,
  minutes,
  back
}) {
  return (0, runtime.jsxs)("header", {
    className: "cp-v8-config-head",
    children: [(0, runtime.jsxs)("div", {
      className: "cp-v8-config-top",
      children: [(0, runtime.jsxs)("button", {
        type: "button",
        className: "cp-v8-back",
        onClick: back,
        children: [(0, runtime.jsx)(ArrowLeft, {
          size: 15
        }), " Full Block"]
      }), (0, runtime.jsxs)("b", {
        className: "cp-v8-duration",
        children: [Math.floor(minutes / 60), "h ", String(minutes % 60).padStart(2, "0"), "m"]
      })]
    }), (0, runtime.jsxs)("div", {
      className: "cp-v8-config-main",
      children: [(0, runtime.jsxs)("svg", {
        className: "cp-v8-config-icon",
        width: 23,
        height: 23,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true,
        children: [(0, runtime.jsx)("rect", {
          x: 4,
          y: 4,
          width: 16,
          height: 18,
          rx: 2
        }), (0, runtime.jsx)("rect", {
          x: 9,
          y: 2,
          width: 6,
          height: 4,
          rx: 1,
          fill: "var(--c-surface,#fff)"
        }), (0, runtime.jsx)("path", {
          d: "M8 11h8M8 15h8"
        })]
      }), (0, runtime.jsxs)("div", {
        className: "cp-v8-config-copy",
        children: [(0, runtime.jsx)("strong", {
          children: "Configure Mock"
        }), (0, runtime.jsxs)("small", {
          children: ["Sub-activity ", index, " · ", start, " – ", end]
        })]
      })]
    })]
  });
}

export function MockConfig({row,index,change,onBack,onSave,saving,editable,mocks,hierarchy,planId,templateId}){
 const cfg=cleanConfig(row),batches=cfg.batches||[],[source,setSource]=useState('4tier'),[selected,setSelected]=useState(''),[count,setCount]=useState(5),[tier,setTier]=useState({}),[bulk,setBulk]=useState(''),[error,setError]=useState(''),[editing,setEditing]=useState(null),[otherId,setOtherId]=useState(''),[previewBatch,setPreviewBatch]=useState(null),[previewPaper,setPreviewPaper]=useState(null),[previewLoading,setPreviewLoading]=useState(false);
 const {data:attemptData}=useQuery({queryKey:['user-attempts'],queryFn:()=>apiFetch('/api/user/attempts?offset=0&limit=100'),enabled:source==='attempt'});
 const {data:pickedData}=useQuery({queryKey:['hand-pick'],queryFn:()=>apiFetch('/api/hand-pick'),enabled:source==='picked'});
 const {data:wrongData}=useQuery({queryKey:['cp-editor-wrong',tier.subject_id],queryFn:()=>apiFetch('/api/companion/yesterday-wrong?subject_id='+encodeURIComponent(tier.subject_id||'all')+'&limit=200'),enabled:source==='revision'});
 const attempts=attemptData?.attempts||[],picked=pickedData?.custom_tests||[];
 const filterParams=new URLSearchParams(Object.entries(tier).filter(([k,v])=>['subject_id','sub_subject_id','topic_id','sub_topic_id','difficulty','rating','history','source','asked_in'].includes(k)&&v&&v!=='all'));
 const {data:matchingData,isLoading:matchingLoading}=useQuery({queryKey:['cp-matching',planId,filterParams.toString()],queryFn:()=>apiFetch(`/api/companion/plans/${encodeURIComponent(planId)}/matching-questions?${filterParams}`),enabled:!!planId&&source==='4tier'&&editable,staleTime:15000,retry:false});
 async function previewPaperNow(only=null){if(!planId)return;setPreviewLoading(true);setError('');try{const config=only?{...cfg,batches:[only],revision:{enabled:false}}:cfg;const result=await apiFetch(`/api/companion/plans/${encodeURIComponent(planId)}/mock-preview`,{method:'POST',body:JSON.stringify({segment_id:row.segment_id||null,template_id:templateId||null,template_row_uid:row.template_row_uid||null,mock_test_id:only?null:row.mock_test_id||null,question_config:config})});setPreviewPaper(result)}catch(e){setError(e.message)}finally{setPreviewLoading(false)}}
 const update=patch=>change({question_config:{...cfg,...patch},...(patch.batches?.length?{mock_test_id:null}:{})}),editTier=(key,value,trail=[])=>setTier(t=>({...t,...Object.fromEntries(trail.map(k=>[k,''])),[key]:value}));
 const chosen=mocks.find(m=>String(m.mock_test_id)===selected);
 const available=chosen?.total_questions||0;
 function add(){try{let batch={id:editing??uid(),kind:source,count:Number(count)};if(!Number.isInteger(batch.count)||batch.count<1||batch.count>400)throw Error('Choose a whole number of questions from 1–400.');
 if(source==='existing'){if(!chosen)throw Error('Select an existing mock.');if(batch.count>available)throw Error('Count exceeds the available questions.');Object.assign(batch,{mock_test_id:chosen.mock_test_id,label:chosen.mock_name});}
 if(source==='4tier'){Object.assign(batch,tier,{label:(hierarchy.subjects||[]).find(x=>String(x.subjectId)===String(tier.subject_id))?.name||'Four-Tier Generator'});}
 if(source==='attempt'){const item=attempts.find(x=>String(x.attemptId)===otherId);if(!item||batch.count>item.totalQuestions)throw Error('Choose a valid attempt and question count.');Object.assign(batch,{attempt_id:item.attemptId,label:item.testName||item.title||'Past attempt'});}
 if(source==='picked'){const item=picked.find(x=>String(x.custom_mock_test_id)===otherId);if(!item||batch.count>item.total_questions)throw Error('Choose a valid hand-picked test and question count.');Object.assign(batch,{custom_mock_test_id:item.custom_mock_test_id,label:item.name});}
 if(source==='revision'){if(batch.count>(wrongData?.available_count||0))throw Error('Not enough available mistakes.');update({revision:{enabled:true,subject_id:tier.subject_id||'all',count:batch.count}});return;}
 if(source==='bulk'){let q=JSON.parse(bulk);let list=Array.isArray(q)?q:q.questions;if(!Array.isArray(list)||!list.length||batch.count>list.length)throw Error('Paste valid Portal question JSON and choose an available count.');Object.assign(batch,{raw_text:bulk.trim(),label:'Bulk / Paste'});}
 if(totalFor({...cfg,batches:editing?batches.map(b=>b.id===editing?batch:b):[...batches,batch]})>400)throw Error('A mock can contain up to 400 questions.');
 update({batches:editing?batches.map(b=>b.id===editing?batch:b):[...batches,batch]});setEditing(null);setError('');setBulk('');
 }catch(e){setError(e.message)}}
 const opts=(label,items,key,id,parent,children=[])=> <label>{label}<select value={tier[key]||''} disabled={!editable||Boolean(parent&&!tier[parent])} onChange={e=>editTier(key,e.target.value,children)}><option value="">All</option>{items.map(x=><option key={x[id]} value={x[id]}>{x.name}</option>)}</select></label>;
 const moveBatch=(i,j)=>{if(j<0||j>=batches.length)return;const list=batches.slice();list.splice(j,0,...list.splice(i,1));update({batches:list})};
 const editBatch=b=>{setSource(b.kind);setEditing(b.id);setCount(b.count);setTier({...b,subject_id:String(b.subject_id||''),sub_subject_id:String(b.sub_subject_id||''),topic_id:String(b.topic_id||''),sub_topic_id:String(b.sub_topic_id||'')});setSelected(String(b.mock_test_id||''));setBulk(b.raw_text||'');setOtherId(String(b.attempt_id||b.custom_mock_test_id||''))};
 const timing=cfg.timing_mode||'per_question'; const direct=mocks.find(m=>m.mock_test_id===row.mock_test_id);
 const toggle=(k,label)=><label key={k}><input type="checkbox" checked={!!cfg[k]} onChange={e=>update({[k]:e.target.checked})}/>{label}</label>;
 return <div className="v16-mock"><CPConfigMockHeader index={index+1} minutes={duration(row)} start={time(row.start_minute)} end={time(row.end_minute)} back={onBack}/><section>
 <div className="v16-config-card cp-v8-title-card"><label>Mock Test Title<input value={row.title||''} maxLength={255} disabled={!editable} onChange={e=>change({title:e.target.value})}/></label></div>
 <fieldset disabled={!editable} className="v16-config-card"><strong>Question source</strong><div className="v16-tabs">{[['existing','Existing Mock'],['4tier','Four-Tier'],['bulk','Bulk / Paste']].map(([k,v])=><button type="button" key={k} className={source===k?'active':''} onClick={()=>{setSource(k);setEditing(null);setError('')}}>{v}</button>)}</div><select aria-label="Other sources" value={['existing','4tier','bulk'].includes(source)?'':source} onChange={e=>{setSource(e.target.value);setEditing(null);setError('');setOtherId('')}}><option value="" disabled>More sources</option><option value="revision">Yesterday’s mistakes</option><option value="attempt">Past attempt</option><option value="picked">Hand-picked sample</option></select>
 {source==='existing'&&<CPExistingMockPicker mocks={mocks.map(m=>({...m,mock_test_id:String(m.mock_test_id),subject_name:m.subject_name||'Unassigned',category:m.category||'Uncategorized'}))} draft={{mock_test_id:selected,count}} onChange={d=>{setSelected(d.mock_test_id);setCount(d.count)}}/>}
 {source==='4tier'&&<><div className="v16-grid">{opts('Subject',hierarchy.subjects||[],'subject_id','subjectId',null,['sub_subject_id','topic_id','sub_topic_id'])}{opts('Sub-Subject',(hierarchy.subSubjects||[]).filter(x=>String(x.subjectId)===tier.subject_id),'sub_subject_id','subSubjectId','subject_id',['topic_id','sub_topic_id'])}{opts('Topic',(hierarchy.topics||[]).filter(x=>String(x.subSubjectId)===tier.sub_subject_id),'topic_id','topicId','sub_subject_id',['sub_topic_id'])}{opts('Sub-Topic',(hierarchy.subTopics||[]).filter(x=>String(x.topicId)===tier.topic_id),'sub_topic_id','subTopicId','topic_id')}</div><details><summary>More filters</summary><div className="v16-grid">{[['difficulty','Difficulty',['easy','medium','hard']],['history','My history',['mistakes','unattempted','watch_out']],['rating','Rating',['easy','medium','hard']],['popularity','Popularity',['most_attempted','least_attempted']]].map(([k,l,values])=><label key={k}>{l}<select value={tier[k]||'all'} onChange={e=>editTier(k,e.target.value)}><option value="all">All</option>{values.map(v=><option key={v} value={v}>{({mistakes:'Previously incorrect',watch_out:'Watch out',unattempted:'Unattempted',most_attempted:'Most attempted',least_attempted:'Least attempted'})[v]||v}</option>)}</select></label>)}</div></details></>}
 {source==='revision'&&<><label>Subject<select value={tier.subject_id||''} onChange={e=>editTier('subject_id',e.target.value)}><option value="">All subjects</option>{(hierarchy.subjects||[]).map(x=><option key={x.subjectId} value={x.subjectId}>{x.name}</option>)}</select></label><small>{wrongData?.available_count??'—'} available</small></>}
 {source==='attempt'&&<label>Past attempt<select value={otherId} onChange={e=>setOtherId(e.target.value)}><option value="">Select attempt</option>{attempts.map(x=><option key={x.attemptId} value={x.attemptId}>{x.testName||x.title||'Attempt'} · {x.totalQuestions} Q</option>)}</select></label>}
 {source==='picked'&&<label>Hand-picked test<select value={otherId} onChange={e=>setOtherId(e.target.value)}><option value="">Select test</option>{picked.map(x=><option key={x.custom_mock_test_id} value={x.custom_mock_test_id}>{x.name} · {x.total_questions} Q</option>)}</select></label>}
 {source==='bulk'&&<label>Paste Portal question JSON<textarea rows={5} value={bulk} onChange={e=>setBulk(e.target.value)} placeholder="Paste JSON here"/></label>}
 {source==='4tier'&&<small className="v16-matching"><b>{matchingLoading?'Checking…':matchingData?.matching_count??'—'} matching</b> · duplicates excluded at launch</small>}<div className="v16-qty"><label>Questions<input type="number" min="1" max="400" value={count} onChange={e=>setCount(+e.target.value)}/></label><button type="button" className="primary" onClick={add}>{editing?'Update batch':'+ Add batch'}</button></div>{error&&<small role="alert" className="v16-error">{error}</small>}</fieldset>
 <div className="v16-config-card"><div className="v16-card-head"><strong>Batches</strong><b>{totalFor(cfg)||(row.mock_test_id?direct?.total_questions||0:0)} total Qs</b></div>{batches.length>0&&<div className="v16-batch-meter">{batches.map((b,i)=><i key={b.id||i} style={{flex:Math.max(1,b.count||1),background:['#10b981','#6366f1','#f59e0b','#ec4899'][i%4]}}/>)}</div>}{!batches.length&&(row.mock_test_id?<small>Linked mock: {direct?.mock_name||'Existing Mock'}. Add a batch to configure a new selection.</small>:<small>No batches yet. Add a source above.</small>)}{batches.map((b,i)=><div key={b.id||i}><div className="v16-batch"><span>{b.label||b.kind}<small>{b.kind}</small></span><b>{b.count} Q</b><button title="Remove batch" disabled={!editable} onClick={()=>update({batches:batches.filter((_,j)=>i!==j)})}><Trash2 size={14}/></button></div><details className="v16-batch-actions"><summary>Batch actions</summary><div className="v16-template-tools"><button type="button" onClick={()=>previewPaperNow(b)} disabled={previewLoading}>Preview</button><button type="button" disabled={!editable} onClick={()=>editBatch(b)}>Edit</button><button type="button" disabled={!editable||b.kind==="bulk"&&!b.raw_text} onClick={()=>{editBatch(b);setEditing(null)}}>Duplicate</button><button type="button" disabled={!editable||i===0} onClick={()=>moveBatch(i,i-1)}>Move up</button><button type="button" disabled={!editable||i===batches.length-1} onClick={()=>moveBatch(i,i+1)}>Move down</button></div></details>{previewBatch===i&&<small>{b.label||b.kind} · {b.count} requested questions. The server selects the authorized questions when the test starts.</small>}</div>)}{cfg.revision?.enabled&&<div className="v16-batch"><span>Yesterday’s mistakes</span><b>{cfg.revision.count} Q</b><button disabled={!editable} title="Remove revision" onClick={()=>update({revision:{...cfg.revision,enabled:false}})}><Trash2 size={14}/></button></div>}{(batches.length||cfg.revision?.enabled||row.mock_test_id)?<div className="v16-template-tools"><button type="button" disabled={previewLoading} onClick={()=>previewPaperNow()}>{previewLoading?'Loading…':'Preview mock'}</button>{editable&&<button type="button" onClick={()=>{if(window.confirm('Clear all question batches?'))change({mock_test_id:null,question_config:{...cfg,batches:[],revision:{enabled:false}}})}}>Clear all</button>}</div>:null}</div>
 <fieldset disabled={!editable} className="v16-config-card"><details><summary>Marking, Order &amp; Timing</summary><strong className="v16-subheading">Marking</strong><div className="v16-grid">{[['positive','Correct',2],['negative','Penalty',.5]].map(([k,l,d])=><label key={k}>{l}<input type="number" min="0" step=".25" value={cfg[k]??d} onChange={e=>update({[k]:e.target.value})}/></label>)}</div><strong className="v16-subheading">Question Order</strong><div className="v16-grid v16-checks">{[['shuffle','Shuffle questions'],['options','Shuffle options'],['group','Group by batch'],['fresh','Fresh 4-tier questions per launch']].map(([k,l])=>toggle(k,l))}</div><strong className="v16-subheading">Timing</strong><div className="v16-grid"><label>Timing mode<select value={timing} onChange={e=>update({timing_mode:e.target.value})}><option value="per_question">Time per question</option><option value="total">Total exam time</option></select></label><label>{timing==='total'?'Total minutes':'Minutes per question'}<input type="number" min=".01" step="any" value={timing==='total'?cfg.total_minutes??30:cfg.minutes_per_question??1} onChange={e=>update({[timing==='total'?'total_minutes':'minutes_per_question']:e.target.value})}/></label></div><small>Exam duration: {timing==='total'?cfg.total_minutes??30:totalFor(cfg)*(cfg.minutes_per_question??1)} min · Separate from activity</small></details></fieldset>
 {previewPaper&&<div className="v16-config-card v16-preview"><div className="v16-card-head"><strong>Preview mock · {previewPaper.total} questions</strong><button onClick={()=>setPreviewPaper(null)}><X size={16}/></button></div><small>Preview only; the actual paper is selected securely when you start.</small>{previewPaper.questions.map((q,i)=><article key={q.question_id}><b>{i+1}. {q.text}</b><small>{q.batch}</small>{q.options.map((v,j)=><p key={j}>{String.fromCharCode(65+j)}. {v}</p>)}</article>)}</div>} </section><footer><button className="primary" disabled={saving||!editable} onClick={onSave}>{saving?'Saving…':'Save Block'}</button></footer></div>
}

export function CompanionV16BlockEditor({planId,date,start,end,blockId,segmentId,globalMode,onClose,onSaved,onDraftChange,gridDraftRef,block:providedBlock}){
 const qc=useQueryClient(),initialDate=isoDate(date||new Date());
 const [draft,setDraft]=useState(()=>makeDraft(planId,initialDate,start,end)),[focus,setFocus]=useState(null),[configure,setConfigure]=useState(null),[repeat,setRepeat]=useState(initialRepeat),[scope,setScope]=useState('one'),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[conflict,setConflict]=useState(false),[template,setTemplate]=useState(null),[templateName,setTemplateName]=useState(''),[templateSearch,setTemplateSearch]=useState(''),[templateBusy,setTemplateBusy]=useState(false),[selectedTemplate,setSelectedTemplate]=useState(null),[fitTemplate,setFitTemplate]=useState(false),[includeNotes,setIncludeNotes]=useState(true),[includeConfig,setIncludeConfig]=useState(true);
 const initial=useRef(null),drag=useRef(null),loaded=useRef(false),draftCallback=useRef(onDraftChange);draftCallback.current=onDraftChange;
 const {data:plansData,isLoading:plansLoading}=useQuery({queryKey:['companion-plans'],queryFn:()=>apiFetch('/api/companion/plans')});
 const plans=plansData?.plans||[],mocks=plansData?.mock_tests||[],editablePlans=plans.filter(p=>['owner','admin','editor'].includes(p.my_role));
 const actualPlan=providedBlock?.plan_id||planId;
 const recoveryKey=editorKey({planId:actualPlan,blockId,date:initialDate,start,end});
 const {data:blocksData,isLoading:loadingBlock,error:blockLoadError}=useQuery({
   ...rangeOptions(qc,actualPlan,initialDate,initialDate),
   enabled:!!blockId&&!providedBlock&&!!actualPlan&&actualPlan!=='global',
 });
 const {data:prefs}=useQuery({queryKey:['companion-preferences'],queryFn:()=>apiFetch('/api/companion/preferences'),retry:false});
 const {data:hierarchy={}}=useQuery({queryKey:['hierarchy'],queryFn:()=>apiFetch('/api/hierarchy'),enabled:!!configure});
 const selectedPlan=plans.find(p=>String(p.plan_id)===String(draft.plan_id));
 const editable=!!selectedPlan&&['owner','admin','editor'].includes(selectedPlan.my_role)&&!draft.locked&&!draft.segments.some(s=>s.locked);
 const templatesUrl=`/api/companion/plans/${encodeURIComponent(draft.plan_id)}/templates`;
 const {data:templatesData,error:templateError,isLoading:templatesLoading}=useQuery({queryKey:['companion-templates',draft.plan_id],queryFn:()=>apiFetch(templatesUrl),enabled:!!template&&!!draft.plan_id,retry:false});
 const templates=templatesData?.templates||[];
 const {data:conflictData}=useQuery(rangeOptions(qc,draft.plan_id,draft.block_date,draft.block_date));
 const overlap=[...(conflictData?.blocks||[]),...(conflictData?.busy_blocks||[])].find(b=>b.block_id!==blockId&&(!b.block_date||b.block_date===draft.block_date)&&b.start_minute<draft.end_minute&&b.end_minute>draft.start_minute);
 const historyStart=useMemo(()=>{let d=new Date(draft.block_date+'T12:00:00');d.setDate(d.getDate()-365);return isoDate(d)},[draft.block_date]);
 const {data:historyData}=useQuery({
   ...rangeOptions(qc,draft.plan_id,historyStart,draft.block_date),
   enabled:!!draft.plan_id&&draft.segments.some(r=>r.mode==='analysis'),
 });
 const priorMocks=(historyData?.blocks||[]).filter(b=>b.block_id!==blockId).flatMap(b=>(b.segments||[]).filter(r=>r.mode==='mock'&&r.segment_id).map(r=>({...r,block_date:b.block_date,block_title:b.title}))).sort((a,b)=>b.block_date.localeCompare(a.block_date)||b.start_minute-a.start_minute);

 const defaults=m=>Math.max(15,Number(prefs?.calendar_settings?.['duration_'+m])||DEFAULTS[m]||60),snap=Number(prefs?.calendar_settings?.snap)||15;
 const readyDraft = useRef(null);
 useEffect(()=>{
   if(loaded.current)return;
   const block=providedBlock||blocksData?.blocks?.find(b=>String(b.block_id)===String(blockId));
   if(blockId&&!block)return;
   const id=block?.plan_id||(planId==='global'||!planId?editablePlans[0]?.plan_id:planId);
   if(!id)return;
   const original=block
     ? {...block,plan_id:id,notes:block.notes||'',segments:block.segments.map(r=>({...r,uid:r.segment_id||uid()}))}
     : makeDraft(id,initialDate,start,end);
   initial.current=JSON.stringify(original);
   const saved=recoverDraft(recoveryKey,original);
   const next=saved?.draft||original;
   readyDraft.current=next;
   setDraft(next);
   setRepeat(saved?.repeat||initialRepeat);
   setScope(saved?.scope||'one');
   if(block)setFocus(segmentId||null);
   loaded.current=true;
 },[blockId,providedBlock,blocksData,plansData]);
 useEffect(()=>{
   if(!loaded.current || (readyDraft.current && draft!==readyDraft.current))return;
   readyDraft.current=null;
   if(!editable || saving)return;
   if(initial.current===JSON.stringify(draft)&&repeat.mode==='none'&&scope==='one')forgetDraft(recoveryKey);
   else rememberDraft(recoveryKey,draft,scope,repeat);
 },[draft,scope,repeat,editable,saving,recoveryKey]);
 useEffect(()=>{if(loaded.current)draftCallback.current?.({...draft,hasConflict:!!overlap})},[draft,overlap?.block_id]);
 useEffect(()=>{setError('');setConflict(false)},[draft,repeat,scope]);
 useImperativeHandle(gridDraftRef,()=>editable?setDraft:null,[editable]);
 const patch=p=>setDraft(d=>({...d,...p}));
 const patchRow=(id,p)=>setDraft(d=>({...d,segments:d.segments.map(r=>r.uid===id?{...r,...p}:r)}));
 function close(){if(saving)return;if(initial.current&&(initial.current!==JSON.stringify(draft)||repeat.mode!=='none'||scope!=='one')&&prefs?.calendar_settings?.discard!==false&&!window.confirm('Discard unsaved changes?'))return;forgetDraft(recoveryKey);onClose?.()}
 function changeStart(value){let t=+value,delta=t-draft.start_minute;if(t+duration(draft)>1440)return;patch({start_minute:t,end_minute:draft.end_minute+delta,segments:draft.segments.map(r=>({...r,start_minute:r.start_minute+delta,end_minute:r.end_minute+delta}))})}
 function changeEnd(value){const e=+value,rows=resizeFixed(draft.segments,draft.start_minute,e);if(rows)patch({end_minute:e,segments:rows})}
 function changeMode(row,mode){if(!editable||row.mode===mode)return;let rows=draft.segments,index=rows.findIndex(r=>r.uid===row.uid);if(row._default&&!row.segment_id){let res=fixedAllocate(rows,index,defaults(mode),draft.start_minute,draft.end_minute,snap);if(res){rows=res;if(duration(res[index])!==defaults(mode))setNotice(`Default ${defaults(mode)} min does not fit this fixed block. Section set to ${duration(res[index])} min.`);else setNotice('')}}patch({segments:rows.map(r=>r.uid===row.uid?{...r,mode,title:!r.title||r.title===SHORT[r.mode]?SHORT[mode]:r.title,...mode==='mock'&&!r.question_config?{question_config:emptyConfig()}:mode==='analysis'?{auto_link:true}:{} }:r)})}
 function addSection(){let newRow=blankRow(draft.end_minute,draft.end_minute+defaults('study')),rows=fixedAllocate([...draft.segments,newRow],draft.segments.length,defaults('study'),draft.start_minute,draft.end_minute,snap);if(!rows){setNotice('Not enough time for another section. Each section needs at least 15 minutes. Change the main block time to add more.');return}patch({segments:rows});setFocus(newRow.uid);setNotice(duration(rows.at(-1))!==defaults('study')?`Default ${defaults('study')} min does not fit this fixed block. Section set to ${duration(rows.at(-1))} min.`:'')}
 function boundary(i,value){const v=+value;if(i<=0||i>=draft.segments.length)return;const rows=draft.segments.map((r,j)=>j===i?{...r,start_minute:v,_default:false}:j===i-1?{...r,end_minute:v,_default:false}:r);if(valid(rows,draft.start_minute,draft.end_minute))patch({segments:rows})}
 function remove(i){if(draft.segments.length<=1)return;const row=draft.segments[i];if((row.segment_id||row.question_config?.batches?.length)&&!window.confirm('Remove this section and its configuration?'))return;const rows=draft.segments.filter((_,j)=>i!==j);let target=i===0?0:i-1;rows[target]={...rows[target],...i===0?{start_minute:row.start_minute}:{end_minute:row.end_minute}};patch({segments:rows});setFocus(null)}
 function reorder(from,to){if(from===to||from<0||to<0||to>=draft.segments.length)return;const rows=draft.segments.slice();rows.splice(to,0,...rows.splice(from,1));let p=draft.start_minute;patch({segments:rows.map(r=>{const next={...r,start_minute:p,end_minute:p+duration(r)};p=next.end_minute;return next})})}
 async function save(allow=conflict){if(saving||!editable)return;if(!blockId&&prefs?.calendar_settings?.creation_locked)return setError('Unlock session creation to save this draft.');setSaving(true);setError('');try{if(!valid(draft.segments,draft.start_minute,draft.end_minute))throw Error('Sections must cover the full block with at least 15 minutes each.');const title=draft.title.trim()||draft.segments[0]?.title?.trim()||'Study Block';const segments=draft.segments.map((r,i)=>({template_row_uid:r.template_row_uid||null,segment_id:r.segment_id||null,mode:r.mode,title:r.title?.trim()||(r.mode==='study'&&draft.segments.length===1?title:SHORT[r.mode]),start_minute:r.start_minute,end_minute:r.end_minute,mock_test_id:r.mode==='mock'?r.mock_test_id||null:null,question_config:r.mode==='mock'?cleanConfig(r):null,notes:r.notes||'',subject_id:r.subject_id??null,activity_type:r.activity_type??null,linked_mock_segment_id:r.mode==='analysis'?r.linked_mock_segment_id||null:null,auto_link:r.auto_link!==false,assignee:r.assignee||null}));const result=await apiFetch(blockId?`/api/companion/blocks/${blockId}`:`/api/companion/plans/${draft.plan_id}/blocks`,{method:blockId?'PUT':'POST',body:JSON.stringify({title,template_id:draft.template_id||null,notes:draft.notes||'',color:draft.color,block_date:draft.block_date,start_minute:draft.start_minute,end_minute:draft.end_minute,segments,expected_version:blockId?draft.version??null:null,series_scope:scope,recurrence:!draft.series_id&&repeat.mode!=='none'?repeat:null,allow_overlap:allow||prefs?.calendar_settings?.conflict==='allow'})});forgetDraft(recoveryKey);initial.current=JSON.stringify(draft);onSaved?.(result);}
 catch(e){setError(e.message||'Could not save block.');if(e.status===409&&/overlap|time conflict|conflict with/i.test(e.message)&&prefs?.calendar_settings?.conflict!=='prevent')setConflict(true)}finally{setSaving(false)}}
 async function deleteBlock(){if(!blockId||!editable||!window.confirm('Delete this block?'))return;setSaving(true);try{await apiFetch(`/api/companion/blocks/${blockId}?scope=${scope}${draft.version ? "&expected_version="+draft.version : ""}`,{method:'DELETE'});forgetDraft(recoveryKey);onSaved?.({deleted:true,block_id:blockId})}catch(e){setError(e.message)}finally{setSaving(false)}}
 const templateArea=useRef(null);
 useEffect(()=>{
   if(template!=='use')return;
   function outside(event){
     if(!templateArea.current?.contains(event.target))setTemplate(null);
   }
   function escape(event){
     if(event.key==='Escape'){event.stopPropagation();setTemplate(null)}
   }
   document.addEventListener('pointerdown',outside,true);
   document.addEventListener('keydown',escape,true);
   return ()=>{
     document.removeEventListener('pointerdown',outside,true);
     document.removeEventListener('keydown',escape,true);
   };
 },[template]);
 function beginTemplate(mode,t=null){setTemplate(mode);setSelectedTemplate(t);setTemplateName(t?.title||draft.title);setTemplateSearch('');setFitTemplate(false);setIncludeNotes(true);setIncludeConfig(true);setNotice('')}
 function draftTemplateRows(){return draft.segments.map(r=>({uid:r.uid,source_segment_id:r.segment_id||null,source_template_row_uid:r.template_row_uid||null,mode:r.mode,title:titleOf(r),len:duration(r),notes:r.notes||'',mock_test_id:r.mock_test_id||null,question_config:r.mode==='mock'?cleanConfig(r):null,subject_id:r.subject_id??null,activity_type:r.activity_type??null,linked_uid:r.local_link_uid||draft.segments.find(x=>x.segment_id===r.linked_mock_segment_id)?.uid||null,auto_link:r.auto_link!==false}))}
 async function saveTemplate(){
  if(!templateName.trim())return setNotice('Enter a template name.');setTemplateBusy(true);try{
   const t=selectedTemplate||{color:draft.color,notes:draft.notes,rows:draftTemplateRows()};
   const rows=t.rows.map(r=>({...r,notes:includeNotes?r.notes||'':'',...includeConfig?{}:{mock_test_id:null,question_config:r.mode==='mock'?emptyConfig():null,linked_uid:null,auto_link:true}}));
   const body={source_template_id:t.id||draft.template_id||null,title:templateName.trim(),color:t.color||'green',notes:includeNotes?t.notes||'':'',rows};
   const replacing=['rename','edit'].includes(template)&&t.id;
   await apiFetch(replacing?`${templatesUrl}/${encodeURIComponent(t.id)}`:templatesUrl,{method:replacing?'PUT':'POST',body:JSON.stringify(body)});
   await qc.invalidateQueries({queryKey:['companion-templates',draft.plan_id]});setTemplate('manage');setSelectedTemplate(null);setNotice('Template saved.');
  }catch(e){setNotice(e.message)}finally{setTemplateBusy(false)}
 }
 async function deleteTemplate(t){if(!window.confirm('Delete template “'+t.title+'”?'))return;setTemplateBusy(true);try{ await apiFetch(`${templatesUrl}/${encodeURIComponent(t.id)}`,{method:'DELETE'});await qc.invalidateQueries({queryKey:['companion-templates',draft.plan_id]});setNotice('Template deleted.')}catch(e){setNotice(e.message)}finally{setTemplateBusy(false)}}
 function templateDraft(t,fit=false){
  if(!Array.isArray(t?.rows)||!t.rows.length)return null;let pos=draft.start_minute,map=new Map(t.rows.map(r=>[r.uid,uid()]));
  let rows=t.rows.map(r=>({...r,uid:map.get(r.uid),template_row_uid:r.uid,local_link_uid:map.get(r.linked_uid)||null,segment_id:null,start_minute:pos,end_minute:pos+=Math.max(15,+r.len||15)}));
  if(fit){rows=resizeFixed(rows,draft.start_minute,draft.end_minute);if(!rows)return null;pos=draft.end_minute}
  if(pos>1440)return null;return {template_id:t.id,title:t.title,color:t.color||'green',notes:t.notes||'',end_minute:pos,segments:rows}
 }
 function applyTemplate(t){const next=templateDraft(t,fitTemplate);if(!next){setNotice('Template does not fit this block time.');return}if(blockId&&!window.confirm('Applying this template replaces the current draft sections. Continue?'))return;patch(next);setTemplate(null);setFocus(null);setNotice('')}
 function templateTime(t){return (t?.rows||[]).reduce((s,r)=>s+(+r.len||0),0)}
 function selectAnalysisLink(r,value){if(value.startsWith('local:')){patchRow(r.uid,{local_link_uid:value.slice(6),linked_mock_segment_id:null,auto_link:true});return}patchRow(r.uid,{local_link_uid:null,linked_mock_segment_id:value==='__auto__'||!value?null:value,auto_link:value==='__auto__'})}
 function templatePanel(){
  if(!template)return null;const t=selectedTemplate,preview=template==='preview',form=['save','rename','duplicate','edit'].includes(template),list=templates.filter(t=>t.title.toLowerCase().includes(templateSearch.toLowerCase())),draftPreview=preview&&templateDraft(t,fitTemplate);
  return <div className={'v16-template-box'+(preview?' preview':'')} role="dialog" aria-label={preview?'Template preview':template==='use'?'Use template':template==='manage'?'Manage templates':'Save as template'}><div className="v16-card-head"><strong>{preview?'Template preview':template==='use'?'Use template':template==='manage'?'Manage templates':template==='rename'?'Rename template':template==='duplicate'?'Duplicate template':template==='edit'?'Edit template':'Save as template'}</strong><button aria-label="Close template panel" onClick={()=>setTemplate(null)}><X size={18}/></button></div>
  {form?<><label>Template name<input placeholder="Template name" value={templateName} onChange={e=>setTemplateName(e.target.value)}/></label>{template==='edit'&&t?.rows?.map((r,i)=><div key={r.uid} className="v16-grid"><label>Section {i+1}<input value={r.title} onChange={e=>setSelectedTemplate({...t,rows:t.rows.map((x,j)=>j===i?{...x,title:e.target.value}:x)})}/></label><label>Minutes<input type="number" min="15" step="15" value={r.len} onChange={e=>setSelectedTemplate({...t,rows:t.rows.map((x,j)=>j===i?{...x,len:+e.target.value}:x)})}/></label></div>)}<label className="v16-check"><input type="checkbox" checked={includeNotes} onChange={e=>setIncludeNotes(e.target.checked)}/>Include notes</label><label className="v16-check"><input type="checkbox" checked={includeConfig} onChange={e=>setIncludeConfig(e.target.checked)}/>Include mock configurations</label><button className="primary" disabled={templateBusy} onClick={saveTemplate}>Save template</button></>:preview&&t?<><strong>{t.title}</strong><small>{templateTime(t)} min · {t.rows?.length} sections</small><div className="dock-timeline"><div>{(draftPreview?.segments||t.rows||[]).map((r,i)=><span key={i} data-kind={r.mode} style={{flex:draftPreview?duration(r):r.len}}>{draftPreview?duration(r):r.len} min</span>)}</div></div>{(t.rows||[]).map(r=><div key={r.uid} className="v16-template-preview-row"><span>{r.title}</span><b>{r.len} min</b></div>)}<label className="v16-check"><input type="checkbox" checked={fitTemplate} onChange={e=>setFitTemplate(e.target.checked)}/>Fit into current block time</label>{!draftPreview&&<small className="v16-error">Template cannot fit this block.</small>}<div className="v16-template-tools"><button onClick={()=>setTemplate('use')}>Back</button><button className="primary" disabled={!draftPreview} onClick={()=>applyTemplate(t)}>Use template</button></div></>:<><input autoFocus placeholder="Search templates" value={templateSearch} onChange={e=>setTemplateSearch(e.target.value)}/>{templatesLoading?<small>Loading…</small>:templateError?<small role="alert">{templateError.message}</small>:!list.length?<small>No matching templates. Save your current block as a template to add one.</small>:list.map(t=><div key={t.id}><button className="v16-template-item" onClick={()=>{setSelectedTemplate(t);setFitTemplate(draft.start_minute+templateTime(t)>1440);setTemplate('preview')}}><Layers size={18}/><span><b>{t.title}</b><small>{templateTime(t)} min · {t.rows?.length} sections</small></span></button>{template==='manage'&&<div className="v16-template-tools"><button onClick={()=>beginTemplate('edit',t)}>Edit</button><button onClick={()=>beginTemplate('rename',t)}>Rename</button><button onClick={()=>{beginTemplate('duplicate',t);setTemplateName(t.title+' copy')}}>Duplicate</button><button disabled={templateBusy} onClick={()=>deleteTemplate(t)}>Delete</button></div>}</div>)}<button className="v16-template-manage" onClick={()=>template==='manage'?beginTemplate('save'):setTemplate('manage')}>{template==='manage'?'Save current block as template':'Manage templates'}</button></>}
  {notice&&<small role="status">{notice}</small>}</div>
 }
 const timeOptions=Array.from(new Set([...Array.from({length:Math.floor(1440/snap)+1},(_,i)=>i*snap),1440,draft.start_minute,draft.end_minute])).sort((a,b)=>a-b);
 function timeField(i,label){const rows=draft.segments,v=rows[i]?.start_minute??rows.at(-1).end_minute,fixed=i===0||i===rows.length,opts=fixed?[v]:Array.from(new Set([...timeOptions,v])).filter(x=>x>=rows[i-1].start_minute+15&&x<=rows[i].end_minute-15).sort((a,b)=>a-b);return <label>{label}<select disabled={fixed||!editable} value={v} onChange={e=>boundary(i,e.target.value)}>{opts.map(t=><option key={t} value={t}>{time(t)}</option>)}</select></label>}
 const mockRow=draft.segments.find(r=>r.uid===configure);
 if(blockId&&!loaded.current)return <aside className="companion-v16-editor"><header><h2>Edit Study Block</h2><button onClick={onClose}><X size={20}/></button></header><div className="dock-scroll">{blockLoadError?.message||(!loadingBlock&&blocksData?'Study block not found.':'Loading study block…')}</div></aside>;
 if(mockRow)return <aside className="companion-v16-editor"><MockConfig row={mockRow} index={draft.segments.indexOf(mockRow)} change={p=>patchRow(mockRow.uid,p)} onBack={()=>setConfigure(null)} onSave={()=>save()} saving={saving} editable={editable} mocks={mocks} hierarchy={hierarchy} planId={draft.plan_id} templateId={draft.template_id}/>{error&&<div role="alert" className="dock-alert">{error}</div>}</aside>;
 return <aside className="companion-v16-editor" aria-label="Study block editor"><header><h2>{blockId?'Edit':'New'} Study Block</h2><button title="Close editor" onClick={close}><X size={20}/></button></header><div className="dock-scroll">
 <div ref={templateArea} style={{display:"contents"}}><div className="dt-wrap"><button type="button" disabled={!editable} onClick={()=>beginTemplate('use')}><Layers size={15}/>Use template<ChevronDown size={14}/></button><button type="button" disabled={!editable} onClick={()=>beginTemplate('save')}><Bookmark size={14}/>Save as template</button></div>
 {templatePanel()}</div>
 <label className="dock-field">Title<input disabled={!editable} maxLength={255} placeholder="Study block title" value={draft.title} onChange={e=>{let title=e.target.value,r=draft.segments[0];patch({title,...draft.segments.length===1&&r.mode==='study'&&r.title&&r.title===draft.title?{segments:[{...r,title}]}:{}})}}/></label>
 <label className="dock-field">Date<input disabled={!editable} type="date" value={draft.block_date} onChange={e=>e.target.value&&patch({block_date:e.target.value})}/></label>
 <div className="dock-field">Time<div className="dock-time"><select disabled={!editable} aria-label="Start time" value={draft.start_minute} onChange={e=>changeStart(e.target.value)}>{timeOptions.filter(t=>t<=1440-duration(draft)).map(t=><option key={t} value={t}>{time(t)}</option>)}</select>to<select disabled={!editable} aria-label="End time" value={draft.end_minute} onChange={e=>changeEnd(e.target.value)}>{timeOptions.filter(t=>t>=draft.start_minute+15*draft.segments.length).map(t=><option key={t} value={t}>{time(t)}</option>)}</select></div></div>
 <div className="dock-plans"><label className="dock-field">Plan<select disabled={!!blockId||plansLoading} value={draft.plan_id} onChange={e=>patch({plan_id:e.target.value})}>{editablePlans.map(p=><option key={p.plan_id} value={p.plan_id}>{p.title}</option>)}</select></label><RepeatControl date={draft.block_date} rule={repeat} set={setRepeat} series={draft.series_id} scope={scope} setScope={setScope} editing={!editable}/></div>
 <div className="dock-colors">Colour{Object.entries(COLORS).map(([c,v])=><button type="button" disabled={!editable} title={c} aria-pressed={draft.color===c} style={{background:v}} key={c} onClick={()=>patch({color:c})}>{draft.color===c&&<Check size={17} strokeWidth={3}/>}</button>)}</div>
 <div className="dock-timeline">Timeline · {Math.floor(duration(draft)/60)}h {String(duration(draft)%60).padStart(2,'0')}m<div>{draft.segments.map(r=><span key={r.uid} data-kind={r.mode} style={{flex:duration(r)}} title={titleOf(r)}>{duration(r)} min</span>)}</div></div>
 <div className="ds4"><div className="ds4-head"><strong>Sections</strong><button type="button" disabled={!editable} onClick={addSection}><Plus size={14}/> Add section</button></div><small className="cp-fixed-time-note">Sections share the fixed block time. Change the main Start/End to adjust it.</small>{notice&&<small role="alert">{notice}</small>}{draft.segments.map((r,i)=>{const expanded=r.uid===focus,Icon=r.mode==='mock'?ClipboardList:r.mode==='break'?Coffee:r.mode==='analysis'?ChartColumn:null;return <div className={'ds4-row '+r.mode+(expanded?' expanded':'')} key={r.uid} onDragOver={e=>e.preventDefault()} onDrop={()=>{if(drag.current!==null)reorder(drag.current,i);drag.current=null}}><div className="ds4-bar"><button type="button" draggable={editable} aria-label={'Move section '+(i+1)} title="Drag to reorder · Alt + ↑ / ↓" onDragStart={e=>{drag.current=i;e.dataTransfer.setData('text/plain',titleOf(r))}} onDragEnd={()=>drag.current=null} onKeyDown={e=>{if(e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();reorder(i,i+(e.key==='ArrowUp'?-1:1))}}}><GripVertical size={16}/></button><button type="button" aria-expanded={expanded} onClick={()=>setFocus(expanded?null:r.uid)}><b>{i+1}</b>{Icon&&<Icon size={14}/>}<strong>{titleOf(r)}</strong><small>{duration(r)} min</small><ChevronDown size={15}/></button></div>{expanded&&<div className="ds4-body"><label>Mode<select disabled={!editable} value={r.mode} onChange={e=>changeMode(r,e.target.value)}>{Object.entries(MODE).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label><label>{r.mode==='mock'?'Mock Test Title':r.mode==='break'?'Break title':r.mode==='analysis'?'Title':'Topic / Note'}<input disabled={!editable} maxLength={255} value={r.title||''} placeholder={SHORT[r.mode]} onChange={e=>patchRow(r.uid,{title:e.target.value})}/></label>{timeField(i,'Start time')}{timeField(i+1,'End time')}{r.mode==='analysis'&&<label className="wide">Linked mock<select disabled={!editable} value={r.linked_mock_segment_id||(r.local_link_uid?"local:"+r.local_link_uid:r.auto_link!==false?"__auto__":"")} onChange={e=>selectAnalysisLink(r,e.target.value)}><option value="__auto__">Auto-link previous mock</option><option value="">No linked mock</option>{draft.segments.filter(x=>x.mode==='mock'&&x.segment_id).map(x=><option key={x.segment_id} value={x.segment_id}>{titleOf(x)} · {time(x.start_minute)}</option>)}{draft.segments.slice(0,i).filter(x=>x.mode==="mock").at(-1)&&!draft.segments.slice(0,i).filter(x=>x.mode==="mock").at(-1).segment_id&&<option value={"local:"+draft.segments.slice(0,i).filter(x=>x.mode==="mock").at(-1).uid}>{titleOf(draft.segments.slice(0,i).filter(x=>x.mode==="mock").at(-1))} · Suggested</option>}{priorMocks.length>0&&<optgroup label="Other scheduled mocks">{priorMocks.map(x=><option key={x.segment_id} value={x.segment_id}>{titleOf(x)} · {x.block_date} · {time(x.start_minute)}</option>)}</optgroup>}</select></label>}{['break','analysis'].includes(r.mode)&&<label className="wide">{r.mode==='break'?'Notes (optional)':'Analysis notes'}<input disabled={!editable} value={r.notes||''} onChange={e=>patchRow(r.uid,{notes:e.target.value})}/></label>}{r.mode==='break'&&<small className="wide">Excluded from productive study time</small>}{r.mode==='mock'&&<div className="ds4-foot wide"><span>{totalFor(cleanConfig(r))} questions · {cleanConfig(r).batches?.length||0} batches</span><button type="button" onClick={()=>setConfigure(r.uid)}><Settings size={14}/> Configure mock</button></div>}{draft.segments.length>1&&<button type="button" className="ds4-remove" disabled={!editable} onClick={()=>remove(i)}><Trash2 size={13}/> Remove</button>}</div>}</div>})}</div>
 <label className="dock-field">Notes<textarea disabled={!editable} rows="2" placeholder="Add notes…" value={draft.notes||''} onChange={e=>patch({notes:e.target.value})}/></label></div>
 {error?<div className="dock-alert" role="alert">{error}</div>:overlap&&<div className="dock-alert cp-v16-overlap" role="status"><TriangleAlert size={14}/> Overlaps {overlap.title||overlap.plan_title||'scheduled block'} · {time(overlap.start_minute)} – {time(overlap.end_minute)}</div>}<footer>{blockId&&editable&&<button title="Delete block" disabled={saving} onClick={deleteBlock}><Trash2 size={17}/></button>}<button onClick={close}>Cancel</button><button disabled={!editable||saving||!loaded.current} onClick={()=>save()}>{saving?'Saving…':conflict?'Save anyway':'Save block'}</button></footer></aside>;
}
