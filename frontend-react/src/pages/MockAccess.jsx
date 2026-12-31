import { tabStore } from '../lib/accountStorage';
import {useEffect,useState,useRef} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Users, Link2, Info, RotateCw, Ban, X, UserMinus} from 'lucide-react';
import {apiFetch} from '../lib/api';
import '../styles/mock_access.css';

const post=(url,body)=>apiFetch(url,{method:'POST',body:JSON.stringify(body)});
const label=u=>u.name||u.username;
const inviteUrl=token=>location.origin+'/mock-tests#mockInvite='+encodeURIComponent(token);
function Drawer({children,close,title}){
  const ref=useRef();
  useEffect(()=>{
    const el=ref.current;
    el.showModal();
    return ()=>el.close();
  },[]);
  return <dialog ref={ref} aria-label={title} className="upload-panel open mock-access" onCancel={e=>{e.preventDefault();close()}}
    onClick={e=>{if(e.target===ref.current && e.clientX<ref.current.getBoundingClientRect().left)close()}}>
    <div className="panel-header"><Users size={21}/>{title}<button aria-label="Close" className="panel-close" onClick={close}><X size={17}/></button></div>
    <div className="panel-body">{children}</div>
  </dialog>
}
function Person({user,me,children}){
  return <div className="ma-row">
    <span className="ma-face">{label(user)?.split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase()}</span>
    <div className="ma-grow"><b>{label(user)}{user.user_id===me?' (you)':''}</b><small>@{user.username}</small></div>
    {children}
  </div>
}
function remaining(link,now){
  const mins=Math.ceil((Date.parse(link?.expires_at)-now)/60000);
  return mins>0?Math.floor(mins/60)+'h '+mins%60+'m left':'';
}
export function MockAccess({item,close,refresh}){
  const path='/api/mock-collections/'+item.id;
  const {data:d,error,refetch}=useQuery({queryKey:['mock-access',item.id],queryFn:()=>apiFetch(path),refetchInterval:15000,retry:false,gcTime:0});
  const [username,setUsername]=useState(''),[message,msg]=useState(''),[busy,setBusy]=useState(false);
  const [now,tick]=useState(Date.now),[manual,setManual]=useState('');
  useEffect(()=>{const t=setInterval(()=>tick(Date.now()),10000);return ()=>clearInterval(t)},[]);
  const owner=d?.role==='owner',manage=owner||d?.role==='admin';
  const key=kind=>'mock-link:'+item.id+':'+kind;
  async function act(action,body={},confirmText){
    if(busy||(confirmText&&!window.confirm(confirmText)))return;
    setBusy(true);msg('');setManual('');
    try{
      const result=await post(path,{action,...body});
      if(action==='leave'||action==='delete'){refresh(true);close();return}
      if(action==='add')setUsername('');
      if(action==='revoke')tabStore.removeItem(key(body.kind));
      if(action==='generate'){
        tabStore.setItem(key(body.kind),JSON.stringify(result));
        await copy(result.token);
      }
      await refetch();refresh(false);
    }catch(e){msg(e.message)}finally{setBusy(false)}
  }
  async function copy(token){
    const link=inviteUrl(token);
    try{await navigator.clipboard.writeText(link);msg('Link copied.');setManual('')}
    catch{setManual(link);msg('Select and copy the link below.')}
  }
  return <Drawer close={close} title="Manage access">
    <div><h2>{item.subject_name}</h2><small>{item.count===1?'1 test':'All '+item.count+' tests'} and future uploads</small></div>
    {error?<p role="alert">{error.message}</p>:!d?<p>Loading access…</p>:<>
    {manage&&<>
      <form onSubmit={e=>{e.preventDefault();act('add',{username})}}>
        <h3>Add by username</h3><div className="ma-row">
          <input aria-label="Username" placeholder="@  Enter username" value={username} onChange={e=>setUsername(e.target.value)}/>
          <button className="ma-green" disabled={busy||!username.trim()}>Add</button>
        </div>
      </form>
      <div><h3>Invite links</h3>
      {['direct','approval'].map(kind=>{
        const live=d.links.find(l=>l.kind===kind);
        const left=remaining(live,now);
        const saved=JSON.parse(tabStore.getItem(key(kind))||'null');
        const token=left&&saved?.expires_at===live?.expires_at?saved?.token:null;
        const generate=()=>act('generate',{kind},left?'Replace this link? The previous link will stop working.':null);
        return <div className="ma-row ma-link" key={kind}><Link2 size={18}/>
          <div className="ma-grow"><b>{kind==='direct'?'Direct invite':'Request access'}</b>
          <small>{kind==='direct'?'Join instantly':'Requires approval'} · {left||'12 hours'}</small></div>
          <button disabled={busy} className="ma-copy" onClick={token?()=>copy(token):generate}>{left&&!token?'Replace link':'Copy link'}</button>
          {token&&<button disabled={busy} title="Regenerate link" onClick={generate}><RotateCw size={14}/></button>}
          {left&&<button title="Revoke link" disabled={busy} onClick={()=>act('revoke',{kind},'Revoke this link?')}><Ban size={14}/></button>}
        </div>
      })}</div>
      {message&&<div role="status">{message}</div>}
      {manual&&<input value={manual} readOnly onFocus={e=>e.target.select()}/>}
      {d.requests.length>0&&<section><h3>Pending requests <em>{d.requests.length}</em></h3>
        {d.requests.map(u=><Person key={u.user_id} user={u}>
          <button disabled={busy} className="ma-green" onClick={()=>act('approve',{user_id:u.user_id})}>Approve</button>
          <button disabled={busy} onClick={()=>act('reject',{user_id:u.user_id})}>Reject</button>
        </Person>)}</section>}
    </>}
    <section><h3>People with access <em>{d.members.length}</em></h3>
      {d.members.map(u=><Person key={u.user_id} user={u} me={d.me}>
        {owner&&u.role!=='owner'?<select aria-label={'Role for '+u.username} disabled={busy} value={u.role} onChange={e=>act(e.target.value,{user_id:u.user_id})}>
          <option value="admin">Admin</option><option value="member">Member</option>
        </select>:<span style={{textTransform:'capitalize'}}>{u.role}</span>}
        {manage&&u.role!=='owner'&&u.user_id!==d.me&&(owner||u.role==='member')&&<button disabled={busy} title="Remove member" onClick={()=>act('remove',{user_id:u.user_id},'Remove '+label(u)+' from this collection?')}><UserMinus size={15}/></button>}
      </Person>)}
    </section>
    <section><small className="ma-note"><Info size={17}/> Removed members keep their previous results in Attempted Tests.</small></section>
    {!manage&&message&&<div role="alert">{message}</div>}
    <button className="ma-danger" disabled={busy} onClick={()=>act(owner?'delete':'leave',{},owner?'Delete this entire collection and all its mocks for everyone? Existing attempts will be preserved.':'Leave this collection?')}>{owner?'Delete collection':'Leave collection'}</button>
    </>}
  </Drawer>
}

export function MockInvite({token,finish}){
  const [item,setItem]=useState(),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function join(accept){
    setBusy(true);
    try{
      const res=await post('/api/mock-invite',{token,accept});
      if(res.status==='joined')finish(res.id);
      else setItem(res);
    }catch(e){setError(e.message)}finally{setBusy(false)}
  }
  useEffect(()=>{join(false)},[token]);
  return <Drawer title="Mock test invitation" close={()=>finish()}>
    {error?<p role="alert">{error}</p>:!item?<p>Checking invitation…</p>:<>
      <h2>{item.subject_name}</h2><small>By @{item.username} · All current and future tests</small>
      {item.status==='pending'?<p>Request sent. This subject will appear in Mock Tests after approval.</p>:
        <button className="ma-green" disabled={busy} onClick={()=>join(true)}>{item.status==='direct'?'Join collection':'Request access'}</button>}
    </>}
  </Drawer>
}
