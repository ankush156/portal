// Restores the API helper already present in the checked-in production bundle.
// Same-origin session cookie, JSON request/response, and existing 401 redirect.
export async function apiFetch(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'include',
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  if (response.status === 401) {
    try { sessionStorage.removeItem('portal_rq_cache_v1'); } catch (_) {}
    window.location.href = '/login';
    throw new Error('Authentication required');
  }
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
  return response.json();
}
