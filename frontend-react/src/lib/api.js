import { endAccount } from './accountStorage.js';
// Restores the API helper already present in the checked-in production bundle.
// Same-origin session cookie, JSON request/response, and existing 401 redirect.
const validators = new WeakMap();
export async function apiFetch(url, options = {}, previous = null) {
  const validator = validators.get(previous);
  const tag = validator?.url === url ? validator.tag : null;
  const deviceHeader = {};
  if (typeof url==='string' && /^\/api\/(tests\/|pyq\/|attempts$|companion\/(segments|runs)\/)/.test(url)) {
    try {
      let id=localStorage.getItem('portal.mock.device');
      if (!id) {
        id=crypto.randomUUID?.() || '10000000-1000-4000-8000-100000000000'.replace(/[018]/g,c=>
          (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> (+c/4)).toString(16));
        localStorage.setItem('portal.mock.device',id);
      }
      deviceHeader['X-Mock-Device']=id;
    } catch { /* The server refuses a mock start without a device ID. */ }
  }
  if (tag) deviceHeader['If-None-Match'] = tag;
  const response = await fetch(url, {
    credentials: 'include',
    ...options,
    headers: { 'Content-Type': 'application/json', ...deviceHeader, ...(options.headers || {}) },
  });
  if (response.status === 401) {
    endAccount();
    try { sessionStorage.removeItem('portal_rq_cache_v1'); } catch (_) {}
    const replaced=response.headers.get('X-Portal-Replaced');
    window.location.replace('/login?logged_out=1'+(replaced?'&replaced=1':'&expired=1'));
    throw new Error('Authentication required');
  }
  if (tag && response.status === 304) return previous;
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const detail = typeof body.detail === 'string'
      ? body.detail
      : Array.isArray(body.detail)
        ? body.detail.map((issue) => issue.msg || 'Invalid request').join('; ')
        : null;
    const error = new Error(detail || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  const data = await response.json();
  const etag = response.headers.get('ETag');
  if (etag && data && typeof data === 'object') validators.set(data, {url, tag:etag});
  return data;
}
