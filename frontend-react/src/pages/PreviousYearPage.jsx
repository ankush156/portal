import { FileText, CircleCheck, Play, RotateCcw, ChartColumn, BookOpen, Trophy, Clock3 } from 'lucide-react';
import { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import { startPaper } from '../lib/pyq';
import '../styles/previous_year.css';

const unique = values => [...new Set(values.filter(Boolean))];
const dateLabel = value => new Date(value).toLocaleDateString('en-GB', {
  day: '2-digit', month: 'short', year: 'numeric'
});
const examName = ({org,exam}) => exam.startsWith(org+' ') ? exam : org+' '+exam;

function ExamGrid({rows}) {
  const [choice, choose] = useState('');
  const groups = unique(rows.map(row => row.org));
  const current = groups.includes(choice) ? choice : groups[0];
  const exams = rows.filter(row => row.org === current);
  return <div className="pyq-card exam-browser">
    <nav aria-label="Exam categories">{groups.map(org =>
      <button key={org} className={'pyq-exam-tab '+(org===current?'active':'')} onClick={()=>choose(org)}>
        <small>{org}</small> {org} Exams
      </button>)}</nav>
    <section>
      <header><strong>{current} Exams</strong><small>{exams.length} {exams.length===1?'exam':'exams'}</small></header>
      <div className="exam-grid">{exams.map(row =>
        <Link key={row.exam} to={'?'+new URLSearchParams({org:current,exam:row.exam})}>
          <span>{current.slice(0,3)}</span>
          <div><strong>{examName(row)}</strong><small>{row.papers} Papers</small></div>›
        </Link>)}</div>
    </section>
  </div>;
}

function FilterGroup({label,items,selected,onChange}) {
  return <div><div className="pyq-fg-title">{label}</div>
    <div className="pyq-fg-list">{items.map(item =>
      <label key={item} className="pyq-check-label">
        <input type="checkbox" checked={selected.includes(item)}
          onChange={()=>onChange(selected.includes(item) ? selected.filter(v=>v!==item) : [...selected,item])}/>
        {label==='Tier' ? 'Tier '+({1:'I',2:'II',3:'III'}[item]||item) : item}
      </label>)}</div></div>;
}

function Papers({rows,section,search}) {
  const [tiers,setTiers] = useState([]);
  const [years,setYears] = useState([]);
  const [states,setStates] = useState([]);

  const [now,setNow] = useState(Date.now);
  const navigate = useNavigate();
  useEffect(()=>{
    const deadlines = rows.map(p=>Date.parse(p.history[section]?.deadline)).filter(t=>t>now);
    if (!deadlines.length) return;
    const timer=setTimeout(()=>setNow(Date.now()), Math.max(0,Math.min(...deadlines)-Date.now()+100));
    return ()=>clearTimeout(timer);
  },[rows,section,now]);
  const available = rows.filter(p=>!section || p.sections[section]);
  const cards = available.map(p=>{
    const {latest,deadline}=p.history[section]||{};
    const active=Date.parse(deadline)>now;
    const status=active?'In Progress':latest?'Attempted':'Not Attempted';
    if ((states.length && !states.includes(status)) || (tiers.length && !tiers.includes(p.tier)) ||
        (years.length && !years.includes(p.year)) ||
        ![p.name,p.date,p.shift && 'Shift '+p.shift].join(' ').toLowerCase().includes(search)) return null;
    const percent=latest?.maximum>0?Math.max(0,Math.min(100,100*latest.score/latest.maximum)):null;
    const Icon=latest?CircleCheck:FileText;
    const Action=latest&&!active?RotateCcw:Play;
    const dated=p.date && Number.isFinite(Date.parse(p.date));
    return <article key={p.id} className="pyq-row paper-card" aria-label={p.name}>
      <div className="paper-icon"><Icon size={21} aria-hidden="true"/></div>
      <div className="paper-info"><div className="pyq-row-title" title={p.name}>
        {dated?p.name.replace(/\s*\(Held On:.*$/i,''):p.name}
        {dated&&<span>{dateLabel(p.date)}</span>}
        {dated&&!!p.shift&&<small>Shift {p.shift}</small>}
      </div>
        {!latest&&<div className="pyq-performance">{active?'In progress':'Not attempted'}</div>}
        {latest && <div className="pyq-performance">
          <span><Trophy/>Rank XX/XX</span><span>Marks <strong>{Number(latest.score)}/{Number(latest.maximum)}</strong></span>
          <span><Clock3/>Last attempted {dateLabel(latest.submitted)}</span>
        </div>}
        {Number.isFinite(percent)&&<div className="paper-score" role="meter" aria-label="Latest score"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
          aria-valuetext={latest.score+' of '+latest.maximum}>
          <div className={percent>=70?'high':'low'} style={{width:percent+'%'}}/>
        </div>}
      </div>
      <div className="pyq-row-actions">
        <button className={latest&&!active?'btn-secondary':'btn-primary'}
          onClick={()=>active && p.history[section].resume ? navigate("/tests/"+p.history[section].resume) : startPaper(navigate,p.id,section)}>
          <Action/>{active?'Resume':latest?'Re-attempt':'Start Test'}
        </button>
        {latest && <>
          <Link className="btn-secondary" to={'/analysis/'+latest.id}><ChartColumn/>Analysis</Link>
          <Link className="btn-secondary" to={'/tests/'+latest.id+'?mode=analysis&attemptId='+latest.id}><BookOpen/>Solutions</Link>
        </>}
      </div>
    </article>;
  }).filter(Boolean);
  return <div className="pyq-body-grid">
    <div className="pyq-list">{cards.length ? cards : <div className="pyq-row">No matching papers.</div>}</div>
    <aside className="pyq-filter-sidebar">
      <FilterGroup label="Tier" items={unique(available.map(p=>p.tier)).sort()} selected={tiers} onChange={setTiers}/>
      <div className="pyq-divider"/>
      <FilterGroup label="Status" items={['Attempted','In Progress','Not Attempted']} selected={states} onChange={setStates}/>
      <div className="pyq-divider"/>
      <FilterGroup label="Year" items={unique(available.map(p=>p.year)).sort((a,b)=>b-a)} selected={years} onChange={setYears}/>
    </aside>
  </div>;
}

export function PreviousYearPage() {
  const [params,setParams]=useSearchParams();
  const org=params.get('org')||'';
  const exam=params.get('exam')||'';
  const section=params.get('section')||'';
  const [input,setInput]=useState('');
  useEffect(()=>setInput(''),[exam,org]);
  const search=input.trim().toLowerCase();
  const {data=[],isLoading,error,refetch}=useQuery({
    queryKey:['pyq-tests',org,exam],
    queryFn:()=>apiFetch('/api/pyq/catalogue?'+new URLSearchParams({org,exam})),
    staleTime:0,refetchOnMount:'always'
  });
  const subjects=exam ? unique(data.flatMap(p=>Object.keys(p.sections))) : [];
  const select=section=>setParams({org,exam,section},{replace:true});
  const matches=exam ? data : data.filter(row=>examName(row).toLowerCase().includes(search));
  return <div className="page-pyq"><div className="pyq-container">
    <section className="pyq-card pyq-header-card">
      <div className="pyq-header-row">
        <div><h1>{exam && <Link aria-label="Back to exams" to="/previous-year">←</Link>}Previous Year Papers</h1>
          <p>Practice official previous year question papers &amp; sectional shifts</p></div>
        <div className="pyq-top-right">
          <input type="search" className="pyq-search" value={input} onChange={e=>setInput(e.target.value)}
            placeholder={exam?'Search shift or date...':'Search exam...'} aria-label={exam?'Search papers':'Search exams'}/>
          {exam && <div className="pill-group">
            <button className={'seg-pill '+(!section?'active':'')} onClick={()=>select('')}>Full Papers</button>
            <button className={'seg-pill '+(section?'active':'')} disabled={!subjects.length}
              onClick={()=>select(section||subjects[0])}>Sectional Tests</button>
          </div>}
        </div>
      </div>
      {section && <div className="pill-group subject-tabs">{subjects.map(name=>{
        const counts=unique(data.map(p=>p.sections[name]));
        const label={'General Awareness':'General Awareness (GS)','Quantitative Aptitude':'Quantitative Aptitude (Maths)'}[name]||name;
        return <button key={name} className={'seg-pill '+(section===name?'active':'')} onClick={()=>select(name)}>
          {label} ({counts.length===1?counts[0]:Math.min(...counts)+'–'+Math.max(...counts)} Qs)
        </button>;
      })}</div>}
    </section>
    {error ? <button className="pyq-card" onClick={()=>refetch()}>Could not load papers. Retry</button>
      : isLoading ? <div role="status">Loading…</div>
      : !matches.length ? <div className="pyq-card">No matching exams.</div>
      : exam ? <Papers key={JSON.stringify([org,exam,section])} rows={data} section={section} search={search}/>
      : <ExamGrid rows={matches}/>}
  </div></div>;
}
