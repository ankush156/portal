const clamp = (value, low, high) => Math.max(low, Math.min(value, high)),
  duration = row => row.end_minute - row.start_minute;
function resizeDraft(e, t, a, n = 0) {
  return {
    ...e,
    start_minute: t,
    end_minute: a,
    segments: e.segments.map((o, r) => ({
      ...o,
      start_minute: r ? o.start_minute + n : t,
      end_minute: r === e.segments.length - 1 ? a : o.end_minute + n
    }))
  };
}
function moveDraft(e, t, a = e.block_date) {
  return t = clamp(t, 0, 1440 - duration(e)), {
    ...resizeDraft(e, t, t + duration(e), t - e.start_minute),
    block_date: a
  };
}

// Snap the pointer delta, including movement of the scrolling day column.
export function dragDraft(event,draft,setDraft,slotHeight,firstHour,lastHour,snap,cleanup){
  event.stopPropagation()
  if(event.button!==0||!setDraft)return
  event.preventDefault()
  cleanup.current?.()
  const edge=event.target.dataset.edge
  const column=event.currentTarget.parentElement
  const origin=column.getBoundingClientRect().top
  const x=event.clientX,y=event.clientY
  const columns=[...column.parentElement.querySelectorAll('[data-grid-date]')]
  let lastPosition
  function move(pointer){
    if(pointer.pointerId!==event.pointerId)return
    if(Math.hypot(pointer.clientX-x,pointer.clientY-y)<4)return
    const target=edge?column:columns.find(el=>{
      const box=el.getBoundingClientRect()
      return pointer.clientX>=box.left&&pointer.clientX<box.right
    })
    if(!target)return
    const delta=Math.round((pointer.clientY-y+origin-target.getBoundingClientRect().top)*60/slotHeight/snap)*snap
    const position = target.dataset.gridDate + ':' + delta
    if(position===lastPosition)return
    lastPosition=position
    const {start_minute:start,end_minute:end,segments}=draft
    if(edge==='start')setDraft(resizeDraft(draft,clamp(start+delta,firstHour*60,segments[0].end_minute-15),end))
    else if(edge==='end')setDraft(resizeDraft(draft,start,clamp(end+delta,segments.at(-1).start_minute+15,lastHour*60)))
    else setDraft(moveDraft(draft,clamp(start+delta,firstHour*60,Math.max(firstHour*60,lastHour*60-duration(draft))),target.dataset.gridDate))
  }
  function cancel(e){
    if(e.key==='Escape'){e.stopImmediatePropagation();setDraft(draft);stop()}
  }
  function release(pointer){
    if(pointer.pointerId!==event.pointerId)return
    if(pointer.type==='pointercancel')setDraft(draft)
    stop()
  }
  function stop(){
    window.removeEventListener('pointercancel',release)
    window.removeEventListener('pointermove',move)
    window.removeEventListener('pointerup',release)
    window.removeEventListener('blur',stop)
    window.removeEventListener('keydown',cancel,true)
    cleanup.current=null
  }
  cleanup.current=stop
  window.addEventListener('pointercancel',release)
  window.addEventListener('pointermove',move)
  window.addEventListener('pointerup',release)
  window.addEventListener('blur',stop)
  window.addEventListener('keydown',cancel,true)
}
