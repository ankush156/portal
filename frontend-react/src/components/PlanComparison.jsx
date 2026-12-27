import {useEffect,useRef,useState} from 'react';
import {Users,ChevronDown} from 'lucide-react';
import './PlanComparison.css';

function Face({member,index}) {
  const label=member.name+(member.mine?' (you)':'');
  const color=['#673ab7','#126cca','#b44719'][index] || 'hsl('+((index*137)%360)+' 65% 34%)';
  return <span className="plan-face" style={{background:color}} title={label} aria-label={label}>{Array.from(member.name)[0]?.toUpperCase()}</span>;
}

export function MemberMenu({members}) {
  const [open,setOpen]=useState(false);
  const ref=useRef(null);
  useEffect(()=>{
    if(!open)return;
    function close(event){
      if(event.type==='keydown'?event.key==='Escape':!ref.current?.contains(event.target))setOpen(false);
    }
    document.addEventListener('pointerdown',close);
    document.addEventListener('keydown',close);
    return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',close)};
  },[open]);
  return <div className="plan-menu" ref={ref}>
    <button type="button" aria-expanded={open} onClick={()=>setOpen(!open)}><Users size={14}/>Plan Members ({members.length})<ChevronDown size={11}/></button>
    {open&&<div>{members.map((m,i)=><div key={i}><Face member={m} index={i}/>{m.name}{m.mine?' (you)':''}</div>)}</div>}
  </div>;
}

export function Votes({members,qid,option}) {
  const faces=members.map((m,i)=>m.answers[qid]===option?<Face key={i} member={m} index={i}/>:null);
  if(!faces.some(Boolean))return null;
  return <span className={option==null?'plan-skipped':'plan-votes'}>{option==null&&<span>Skipped</span>}{faces}</span>;
}

const duration=s=>Math.floor(s/60)+'m '+String(s%60).padStart(2,'0')+'s';
export function PlanComparison({members}) {
  return <div className="card">
    <div className="card-title">Plan comparison</div>
    <div className="table-wrap"><table>
      <thead><tr>{['Member','Attempted','Correct','Wrong','Skipped','Score','Accuracy','Time spent','Avg / Q'].map(k=><th key={k}>{k}</th>)}</tr></thead>
      <tbody>{members.map((m,i)=><tr key={i}>
        <td><span className="plan-person"><Face member={m} index={i}/>{m.name}{m.mine?' (you)':''}</span></td>
        <td>{m.correct+m.wrong}/{m.total}</td><td style={{color:'#059669'}}>{m.correct}</td>
        <td style={{color:'#dc2626'}}>{m.wrong}</td><td>{m.skipped}</td>
        <td>{m.score} / {m.max}</td><td>{Number(m.accuracy).toFixed(1)}%</td>
        <td>{duration(m.seconds)}</td><td>{Math.round(m.seconds/m.total)}s</td>
      </tr>)}</tbody>
    </table></div>
    <small>Submitted attempts in this round. Questions may vary by member.</small>
  </div>;
}
