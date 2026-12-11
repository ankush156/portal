import { createClient } from '@supabase/supabase-js';

let clientPromise = null;

export async function getSupabaseClient() {
  if (!clientPromise) {
    clientPromise = (async () => {
      const res = await fetch('/api/auth/config');
      if (!res.ok) {
        throw new Error('Could not load auth configuration.');
      }
      const cfg = await res.json();
      if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
        throw new Error('Server is missing Supabase configuration.');
      }
      return createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    })().catch((err) => {
      clientPromise = null;
      throw err;
    });
  }
  return clientPromise;
}

export function clearSupabaseLocalTokens() {
  try {
    Object.keys(localStorage).forEach((k) => {
      if (k.startsWith('sb-') && k.includes('-auth-token')) {
        localStorage.removeItem(k);
      }
    });
  } catch (_) {
    // Ignore storage errors
  }
}

export async function logoutUser() {
  try {
    const supa = await getSupabaseClient();
    await supa.auth.signOut({ scope: 'local' });
  } catch (_) {
    // Fallback to manual token cleanup below
  }
  clearSupabaseLocalTokens();
  try {
    sessionStorage.removeItem('portal_rq_cache_v1');
  } catch (_) {
    // Ignore storage errors
  }
  try {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
  } catch (_) {
    // Ignore network errors on logout
  }
  window.location.href = '/login?logged_out=1';
}
