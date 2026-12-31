import {useEffect, useRef, useState} from 'react';
import {apiFetch} from './api.js';
import {tabStore} from './accountStorage.js';

const draftKey = path => 'checkpoint:' + path;
const pathNow = () => location.pathname + location.search;

export function useCheckpoint(enabled, data) {
  const current = useRef();
  const queue = useRef(Promise.resolve());
  const version = useRef(0);
  const done = useRef(false);
  const [status, setStatus] = useState('');
  current.current = {...data, path: pathNow()};

  function send(method) {
    const value = current.current;
    const id = ++version.current;
    const deleting = method === 'DELETE';
    const local = !deleting && tabStore.setItem(draftKey(value.path),
      JSON.stringify({handoff: value, time: Date.now()}));
    const warning = local ? 'Saved on this tab. Retrying sync…' : 'Not saved. Keep this tab open. Retrying…';
    if (!deleting) setStatus(navigator.onLine ? 'Saving…' : 'Offline. ' + warning);
    queue.current = queue.current.then(async () => {
      if (id !== version.current) return;
      try {
        await apiFetch('/api/auth/checkpoint', {
          method, body: JSON.stringify(deleting ? {path:value.path} : value),
          signal: AbortSignal.timeout(12000),
        });
        if (id === version.current) setStatus(deleting ? '' : 'Saved');
      } catch {
        if (id === version.current) setStatus(deleting ? 'Submitted. Could not clear the server draft.' : warning);
      }
    });
    return queue.current;
  }

  useEffect(() => {
    if (!enabled) return;
    done.current = false;
    const save = () => { if (!done.current) send('PUT'); };
    save();
    const timer = setInterval(save, 15000);
    window.addEventListener('online', save);
    window.addEventListener('offline', save);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', save);
      window.removeEventListener('offline', save);
    };
  }, [enabled,data.userAnswers,data.reviewStatus,data.currentIdx,data.mode,data.isPaused,data.language,data.isWatchOut,data.questions]);

  function clearCheckpoint() {
    done.current = true;
    tabStore.removeItem(draftKey(current.current.path));
    return send('DELETE');
  }
  return {clearCheckpoint, status: enabled ? status : ''};
}

export function restoreDraft(saved, questions) {
  const path = pathNow();
  let record = saved;
  try {
    const local = JSON.parse(tabStore.getItem(draftKey(path)));
    const age = Date.now() - local?.time;
    if (age >= 0 && age < 86400000 && (!saved?.handoff || age < Number(saved.elapsed) * 1000)) {
      record = {...local, elapsed: age / 1000};
    }
  } catch { /* Ignore malformed storage. */ }
  const d = record?.handoff;
  if (!d || d.path !== path || !Array.isArray(d.ids) || d.ids.length !== questions.length ||
      !questions.every((q,i) => q.questionId === d.ids[i])) return null;
  return {...d,totalTimerSeconds:d.totalTimerSeconds + (d.isPaused ? 0 : Math.max(0,Math.floor(record.elapsed || 0)))};
}
