import {tabStore} from './accountStorage.js';

export function editorKey({planId, blockId, date, start, end}) {
  const slot = blockId || ['new', date, start ?? 540, end ?? 600].join(':');
  return 'companion:editor:' + planId + ':' + slot;
}

export function rememberDraft(key, draft, scope, repeat) {
  // Never replay a create or update request automatically. Only restore form data.
  return tabStore.setItem(key, JSON.stringify({savedAt: Date.now(), draft, scope, repeat}));
}

export function recoverDraft(key, source) {
  try {
    const record = JSON.parse(tabStore.getItem(key));
    if (!record) return null;
    const draft = record.draft;
    if (Date.now() - record.savedAt < 86400000 &&
        (draft.block_id ?? null) === (source.block_id ?? null) &&
        draft.plan_id === source.plan_id &&
        (draft.version ?? null) === (source.version ?? null) &&
        !source.locked && !source.segments.some(s => s.locked) &&
        Array.isArray(draft.segments) && draft.segments.length) return record;
  } catch { /* Invalid or stale drafts cannot safely replace a live block. */ }
  forgetDraft(key);
  return null;
}

export function forgetDraft(key) {
  if (key) tabStore.removeItem(key);
}
