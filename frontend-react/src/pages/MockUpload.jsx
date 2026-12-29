import {useRef,useState} from 'react';
import {Upload,FileJson,X} from 'lucide-react';
import {apiFetch} from '../lib/api';

const identity=m=>JSON.stringify([m.subject_name??m.subject,m.category,m.mock_name].map(x=>String(x).trim().toLowerCase()));
function parse(text,name){
  let mock;
  try{ mock=JSON.parse(text.replace(/^\uFEFF/,'').trim()) }catch{return {name,error:'Invalid JSON'}}
  for(const field of ['subject','mock_name','category']){
    if(typeof mock?.[field]!=='string'||!mock[field].trim())return {name,error:'Missing '+field};
  }
  if(!Array.isArray(mock.questions)||!mock.questions.length)return {name,error:'Missing questions'};
  for(const [i,q] of mock.questions.entries()){
    const error=reason=>({name,error:'Question #'+(i+1)+': '+reason});
    if(!(q?.content_json||q?.question||q?.question_text||q?.preamble||q?.assertion))return error('Missing question text');
    const ids=Array.isArray(q.options_json)&&q.options_json.length
      ? q.options_json.map(o=>String(o?.id||'').trim().toLowerCase())
      : [...'abcde'].filter(k=>q['option_'+k]);
    if(ids.length<2||ids.length>5||ids.slice().sort().join('')!=='abcde'.slice(0,ids.length))
      return error('Use unique consecutive option IDs starting at A and ending at or before E');
    if(!ids.includes(String(q.correct_answer||'').trim().toLowerCase()))
      return error('Correct answer must be one of '+ids.join(', ').toUpperCase());
  }
  return {mock,name};
}

export default function MockUpload({existing,close,refresh,collections=[],initial='' }){
  const [dest,setDest]=useState(initial);
  const targets=collections.filter(c=>c.role==='admin');
  const target=targets.find(c=>c.id===dest);
  const [files,setFiles]=useState([]),[paste,setPaste]=useState(false),[text,setText]=useState('');
  const [busy,setBusy]=useState(false),[message,msg]=useState('');
  const lock=useRef(false),picker=useRef(null),done=useRef(new Set());
  const seen=new Set([...existing.filter(t=>dest?t.collection_id===dest:!t.collection_id||collections.some(c=>c.id===t.collection_id&&c.role==='owner')).map(identity),...done.current]);
  const list=(paste?(text.trim()?[parse(text,'Pasted JSON')]:[]):files).map(item=>{
    if(!item.mock||item.saved)return item;
    if(dest&&item.mock.subject.trim().toLowerCase()!==target?.subject_name.toLowerCase())return {...item,error:'Subject must match the destination'};
    const key=identity(item.mock);
    if(seen.has(key))return {...item,error:'Duplicate mock'};
    seen.add(key);
    return item;
  });
  const ready=list.filter(x=>!x.error&&!x.saved);
  async function add(input){
    if(lock.current)return;
    lock.current=true;setBusy(true);msg('');
    try{
      const batch=[];
      for(const f of Array.from(input)){
        try{batch.push(/\.json$/i.test(f.name)?parse(await f.text(),f.name):{name:f.name,error:'Choose a .json file'})}
        catch{batch.push({name:f.name,error:'Cannot read file'})}
      }
      setFiles(old=>old.concat(batch));
    }finally{lock.current=false;setBusy(false)}
  }
  async function save(){
    if(lock.current||!ready.length)return;
    lock.current=true;setBusy(true);
    let count=0;
    try{
      for(const item of ready){
        msg('Importing '+item.name+'…');
        let update;
        try{
          await apiFetch('/api/mock-tests',{method:'POST',body:JSON.stringify({json_data:item.mock,collection_id:dest||undefined})});
          done.current.add(identity(item.mock));count++;update={saved:true};
        }catch(e){update={error:e.message};if(paste){msg(e.message);return}}
        if(!paste)setFiles(old=>old.map(x=>x===item?{...x,...update}:x));
      }
      if(paste){close();return}
      msg(count+' imported · '+(ready.length-count)+' failed · '+(list.length-ready.length)+' skipped');
    }finally{if(count)refresh();lock.current=false;setBusy(false)}
  }
  return <>
    <div className="panel-overlay open" onClick={()=>!busy&&close()}/>
    <div className="upload-panel open" role="dialog" aria-label="Add Mock Test" aria-modal="true">
      <div className="panel-header">📋 Add Mock Test<button disabled={busy} className="panel-close" aria-label="Close" onClick={close}>×</button></div>
      <div className="panel-body mock-import">
        {targets.length>0&&<label className="ma-target">Destination
          <select disabled={busy||files.some(x=>x.saved)} value={dest} onChange={e=>{setDest(e.target.value);msg('')}}>
            <option value="">My collections · use JSON subject</option>
            {targets.map(c=><option key={c.id} value={c.id}>{c.subject_name} · By {c.username} (Admin)</option>)}
          </select>
        </label>}
        <div className="import-tabs">{['Upload files','Paste JSON'].map((label,i)=><button key={label} disabled={busy} aria-pressed={paste===!!i} onClick={()=>{setPaste(!!i);msg('')}}>{label}</button>)}</div>
        {paste?<textarea aria-label="Paste JSON content" className="panel-textarea" value={text} disabled={busy} placeholder="Paste JSON content" onChange={e=>{setText(e.target.value);msg('')}}/>:
        <div className="import-drop" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();add(e.dataTransfer.files)}}>
          <Upload/><b>Drop JSON files here</b>
          <input type="file" hidden multiple accept=".json,application/json" ref={picker} onChange={e=>{add(e.target.files);e.target.value=''}}/>
          <button className="add-btn" disabled={busy} onClick={()=>picker.current.click()}>Choose files</button>
          <small>Select one or more .json files</small>
        </div>}
        {!paste&&!!files.length&&<b>{files.length} files selected</b>}
        {list.map((item,i)=><div className="import-file" key={i}><FileJson size={18}/><div><b>{item.name}</b>
          {item.mock&&<small>{item.mock.mock_name} · {item.mock.questions.length} questions</small>}</div>
          <span className={item.error?'invalid':''}>{item.error||(item.saved?'Imported':'Ready')}</span>
          {!paste&&<button disabled={busy} aria-label={'Remove '+item.name} onClick={()=>{setFiles(old=>old.filter((_,j)=>j!==i));msg('')}}><X size={15}/></button>}
        </div>)}
        <div role="status">{message}</div>
      </div>
      <div className="panel-footer"><button className="btn" disabled={busy} onClick={close}>{files.some(x=>x.saved)?'Done':'Cancel'}</button>
        <button className="add-btn" disabled={busy||!ready.length} onClick={save}>{paste?'✓ Save Mock Test':'Import '+ready.length+' mock'+(ready.length===1?'':'s')}</button>
      </div>
    </div>
  </>
}
