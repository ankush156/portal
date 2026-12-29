import {useEffect,useRef} from 'react';
import {apiFetch} from './api';

export function useCheckpoint(enabled,data){
  const current=useRef(),queue=useRef(Promise.resolve()),finished=useRef(false),version=useRef(0);
  current.current={...data,path:location.pathname+location.search};
  function send(method){
    const value=current.current;
    const id=++version.current;
    queue.current=queue.current.catch(()=>{}).then(()=>id===version.current&&apiFetch('/api/auth/checkpoint',{
      method,body:JSON.stringify(method==='DELETE'?{path:value.path}:value),signal:AbortSignal.timeout(12000)
    })).catch(()=>{});
    return queue.current;
  }
  useEffect(()=>{
    if(!enabled)return;
    finished.current=false;
    const save=()=>{if(!finished.current)send('PUT')};
    save();
    const timer=setInterval(save,20000);
    window.addEventListener('online',save);
    return ()=>{clearInterval(timer);window.removeEventListener('online',save)};
  },[enabled,data.userAnswers,data.reviewStatus,data.currentIdx,data.mode,data.isPaused,data.language,data.isWatchOut,data.questions]);
  return ()=>{finished.current=true;return send('DELETE')};
}

export function restoreDraft(saved,questions){
  const d=saved?.handoff;
  if(!d||!Array.isArray(d.ids)||d.ids.length!==questions.length||!questions.every((q,i)=>q.questionId===d.ids[i]))return null;
  return {...d,totalTimerSeconds:d.totalTimerSeconds+(d.isPaused?0:Math.max(0,Math.floor(saved.elapsed||0)))};
}
