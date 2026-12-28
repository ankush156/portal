import {useState,useRef} from 'react';
import {useTheme} from '../context/ThemeContext';
import {Link,Navigate,useNavigate,useParams,useSearchParams} from 'react-router-dom';
import {useQuery} from '@tanstack/react-query';
import {apiFetch} from '../lib/api';
import '../styles/test_runner.css';
import '../styles/pyq_setup.css';

export function TestSkeleton(){
  return <div role="status" aria-label="Loading examination" className="tr-shell pyq-loading">
    <div className="test-header">Loading examination…</div>
    <div className="pyq-columns"><main>{[1,2,3,4,5].map(n=><i key={n}/>)}</main><aside><i/><i/><i/></aside></div>
  </div>
}

export function PyqSetup(){
  const {paper}=useParams();
  const [params]=useSearchParams();
  const section=params.get('section')||'';
  const path=encodeURIComponent(paper)+'?section='+encodeURIComponent(section);
  const {data,error,refetch}=useQuery({
    queryKey:['paper-setup',path],queryFn:()=>apiFetch('/api/pyq/setup/'+path),
    retry:false,staleTime:0,gcTime:0,refetchOnWindowFocus:false,refetchOnReconnect:false
  });
  if(error) return <div className="tr-shell pyq-error">{error.message}
    <button onClick={()=>refetch()}>Retry</button><Link to="/previous-year">Back to papers</Link></div>;
  if(!data) return <TestSkeleton/>;
  if(data.resume) return <Navigate replace to={'/tests/'+data.resume}/>;
  return <Instructions key={path} data={data} path={path}/>;
}

function duration(seconds){
  return Math.floor(seconds/60)+' min'+(seconds%60?' '+seconds%60+' sec':'');
}

// Round cumulative boundaries so all adjusted parts add up to exactly the chosen total.
function scale(parts,total){
  const sum=parts.reduce((a,p)=>a+p.minutes,0);
  let used=0,weight=0;
  return parts.map(p=>{
    weight+=p.minutes;
    const end=Math.round(total*60*weight/sum);
    const value=end-used;
    used=end;
    return value;
  });
}

function Stepper({value,change,label,min=1}){
  return <span className="pyq-step">
    <button aria-label={'Decrease '+label} disabled={value<=min} onClick={()=>change(value-1)}>−</button>
    <input type="number" aria-label={label+' minutes'} min={min} max="1440" value={value||''}
      onChange={e=>change(Math.min(1440,Math.max(0,Math.floor(Number(e.target.value)))))}
      onBlur={()=>{if(value<min)change(min)}}/> min
    <button aria-label={'Increase '+label} disabled={value>=1440} onClick={()=>change(value+1)}>+</button>
  </span>
}

export function ExamSetup({questions,title,practice=false,onBegin,onBack}){
  const groups=new Map();
  for(const q of questions){
    const name=q.sectionName||'Questions';
    groups.set(name,(groups.get(name)||0)+1);
  }
  const parts=Array.from(groups,([name,count])=>({name,count,marks:count*2}));
  return <Instructions data={{title,parts,practice,schemes:[[2,0.5]],bilingual:questions.some(q=>q.contentJsonHi?.length||q.content_json_hi?.length)}} onBegin={onBegin} onBack={onBack}/>;
}

export function ScheduledSetup(){
  const {segment}=useParams();
  const [params]=useSearchParams();
  const navigate=useNavigate();
  const url='/api/companion/segments/'+encodeURIComponent(segment)+'/start-mock?reattempt='+(params.get('reattempt')==='true');
  const {data,error,refetch}=useQuery({queryKey:['scheduled-setup',url],queryFn:()=>apiFetch(url.replace('/start-mock?', '/mock-setup?'),{method:'POST'}),retry:false,gcTime:0,refetchOnWindowFocus:false});
  if(error)return <div className="tr-shell pyq-error">{error.message}<button onClick={()=>refetch()}>Retry</button><button onClick={()=>navigate(-1)}>Back</button></div>;
  if(!data)return <TestSkeleton/>;
  const destination=r=>r.companion?.attemptId?'/analysis/'+r.companion.attemptId:'/tests/'+r.test_id;
  if(data.test_id)return <Navigate replace to={destination(data)}/>;
  return <Instructions key={url} data={data} onBegin={async()=>{
    const result=await apiFetch(url,{method:'POST'});
    navigate(destination(result),{replace:true});
  }}/>;
}

export function Instructions({data,path,onBegin,onBack}){
  const fixed=!!onBegin;
  const bilingual=!fixed||data.bilingual;
  const timing=data.durationSeconds?duration(data.durationSeconds):'Untimed';
  const navigate=useNavigate();
  const {theme,toggleTheme}=useTheme();
  const {parts,minutes}=data;
  const [individual,setIndividual]=useState(false);
  const [total,setTotal]=useState(minutes);
  const [custom,setCustom]=useState(()=>parts.map(p=>p.minutes));
  const [lang,setLang]=useState('en');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const lock=useRef(false);
  const key=useRef(null);
  const seconds=fixed?[]:individual?custom.map(v=>v*60):scale(parts,total);
  const sum=seconds.reduce((a,b)=>a+b,0);
  const count=parts.reduce((a,p)=>a+p.count,0);
  const marks=parts.reduce((a,p)=>a+p.marks,0);
  const valid=seconds.every(v=>v>=60&&v<=86400);
  async function begin(){
    if(lock.current||!valid)return;
    lock.current=true;
    setBusy(true);
    try{
      if(onBegin){await onBegin(lang);return;}
      key.current ||= crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
      const body={key:key.current,language:lang,seconds:Object.fromEntries(parts.map((p,i)=>[p.name,seconds[i]]))};
      const {id}=await apiFetch('/api/pyq/start/'+path,{method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});
      navigate('/tests/'+id,{replace:true});
    }catch(err){
      lock.current=false;
      setBusy(false);
      setError(err.message);
    }
  }
  if(busy)return <TestSkeleton/>;
  return <div className="tr-shell pyq-setup">
    <header className="test-header">
      <div className="header-title-main">{fixed?data.title:<>{data.exam} {data.year} · Tier {['','I','II','III'][data.tier]||data.tier}</>}</div>
      <div className="header-center"><strong>Test setup</strong></div>
      <div className="header-right"><button aria-label="Toggle theme" onClick={toggleTheme}>{theme==='dark'?'☾':'☀'}</button>
      <button onClick={()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()}>⛶ Fullscreen</button></div>
    </header>
    <div className="pyq-columns">
      <main>
        <div className="pyq-toolbar">{fixed?<b>{data.durationSeconds?"Scheduled mock":data.practice?"Practice":"Test overview"}</b>:<><b>TIMING　|</b>
          <button className={!individual?'selected':''} onClick={()=>setIndividual(false)}>Whole test</button>
          {parts.length>1&&<button className={individual?'selected':''} onClick={()=>setIndividual(true)}>By section</button>}
          </>}
          {bilingual&&<label>View in <select value={lang} onChange={e=>setLang(e.target.value)}><option value="en">English</option><option value="hi">Hindi</option></select></label>}
        </div>
        <section>
          <h2>Exam instructions</h2>
          {fixed?<><p>{data.durationSeconds?'The plan sets the time limit. The test submits automatically when time runs out.':'Work at your own pace. The timer records elapsed time.'} You can mark questions for review and revisit them before submitting.</p>
          <div className="pyq-table-wrap"><table><thead><tr><th>Section</th><th>Questions</th>{!data.practice&&<th>Marks</th>}</tr></thead>
            <tbody>{parts.map(p=><tr key={p.name}><td>{p.name}</td><td>{data.upTo?"Up to ":""}{p.count}</td>{!data.practice&&<td>{p.marks}</td>}</tr>)}</tbody></table></div></>:<>
          <div>{data.title} · {parts.length===1?parts[0].name:'Full Paper'}</div>
          <div className="pyq-duration"><b>Total duration</b>
            {individual?<strong>{duration(sum)}</strong>:<Stepper value={total} min={parts.length} change={setTotal} label="Total duration"/>}
            <button onClick={()=>{setTotal(minutes);setCustom(parts.map(p=>p.minutes))}}>Reset to {minutes} min</button>
          </div>
          <p>{individual?'Adjust each section separately. The total updates automatically.':'Changing the total adjusts every section proportionally.'}</p>
          <div className="pyq-table-wrap"><table>
            <thead><tr>{['Section','Questions','Marks','Default','Adjusted'].map(h=><th key={h}>{h}</th>)}</tr></thead>
            <tbody>{parts.map((p,i)=><tr key={p.name}>
              <td>{p.name}</td><td>{p.count}</td><td>{p.marks}</td><td>{p.minutes} min</td>
              <td>{individual?<Stepper value={custom[i]} label={p.name} change={v=>setCustom(old=>old.map((n,j)=>j===i?v:n))}/>:duration(seconds[i])}</td>
            </tr>)}</tbody>
            <tfoot><tr><th>Total</th><th>{count}</th><th>{marks}</th><th>{minutes} min</th><th>{duration(sum)}</th></tr></tfoot>
          </table></div>
          {parts.length>1&&<p>Unused time is lost when you move on. You cannot return to a finished section.<br/>When time runs out, the next section starts automatically.</p>}
          {data.practice&&<p role="status">Practice only. This paper has an incomplete answer key or marking scheme, so no score will be saved.</p>}
          {!valid&&<p role="alert">Allow at least one minute per section.</p>}
          </>}
          {error&&<p role="alert">{error}</p>}
        </section>
        {fixed?<button onClick={onBack||(()=>navigate(-1))}>← Back</button>:<Link to={data.returnPath}>Back to papers</Link>}
      </main>
      <aside>
        <h3>Test summary</h3>
        <div>{[[data.upTo?'≤ '+count:count,'Questions'],[data.practice?'—':marks,'Marks'],[parts.length,'Sections'],[fixed?timing:duration(sum),'Duration']].map(([v,l])=>
          <div key={l} className="pyq-summary"><b>{v}</b>{l}</div>)}</div>
        <h3>Marking scheme</h3>
        <div>{data.practice?'Practice · no marks':data.schemes.map(([pos,neg])=>
          <div key={pos+'-'+neg}><div>Correct <b style={{color:'#16a34a'}}>+{pos}</b></div>
          <div>Incorrect <b style={{color:'#dc2626'}}>−{neg.toFixed(2)}</b></div></div>)}
          {!data.practice&&<div>Skipped <b>0</b></div>}</div>
        <h3>Test language</h3>
        <div>{!bilingual?'English':[['en','English'],['hi','हिन्दी']].map(([id,label])=>
          <label key={id}><input type="radio" name="language" checked={lang===id} onChange={()=>setLang(id)}/> {label}</label>)}</div>
        <footer>Timer starts when you begin.
          <button className="action-btn submit-btn" disabled={!valid} onClick={begin}>Begin Test</button></footer>
      </aside>
    </div>
  </div>
}
