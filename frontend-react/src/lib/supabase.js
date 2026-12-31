import { endAccount } from './accountStorage.js';
import { createClient } from '@supabase/supabase-js';

let clientPromise = null;
let projectStorageKey;

export function validRecoverySession(hashParams, session) {
  return Boolean(session?.user?.id && hashParams.get('type') === 'recovery'
    && hashParams.get('access_token') && session.access_token === hashParams.get('access_token'));
}

export async function getSupabaseClient() {
  if (!clientPromise) {
    clientPromise = (async () => {
      let res;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          res = await fetch('/api/auth/config', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
          if (res.ok) break;
        } catch (error) {
          if (attempt) throw error;
        }
        if (!attempt) await new Promise(resolve => setTimeout(resolve, 600));
      }
      if (!res.ok) {
        throw new Error('Could not load auth configuration.');
      }
      const cfg = await res.json();
      if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
        throw new Error('Server is missing Supabase configuration.');
      }
      projectStorageKey = 'sb-' + new URL(cfg.supabaseUrl).hostname.split('.')[0] + '-auth-token';
      // Recovery must never fall back to a session saved by another account.
      const recovering = new URLSearchParams(location.search).get('type') === 'recovery'
        || new URLSearchParams(location.hash.slice(1)).get('type') === 'recovery';
      return createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, recovering ? {
        auth: { persistSession: false, storageKey: 'portal-recovery', autoRefreshToken: false },
      } : undefined);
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
      if (projectStorageKey && (k === projectStorageKey || k.startsWith(projectStorageKey + '-'))) {
        localStorage.removeItem(k);
      }
    });
  } catch (_) {
    // Ignore storage errors
  }
}

export function announceSession(userId) {
  try {
    localStorage.setItem('portal.session.change', JSON.stringify({ userId, time: Date.now() }));
  } catch { /* Session polling also checks the current user. */ }
}

export async function logoutUser() {
  const response = await fetch('/api/auth/logout', {
    method: 'POST', credentials: 'include', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok || !(await response.json()).success) throw new Error('Logout failed');
  const check = await fetch('/api/auth/active', {
    credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(10000),
  });
  if (check.status !== 401) throw new Error('Could not confirm logout');

  try {
    const supa = await getSupabaseClient();
    let timer;
    try {
      await Promise.race([
        supa.auth.signOut({ scope: 'local' }),
        new Promise(resolve => { timer = setTimeout(resolve, 5000); }),
      ]);
    } finally { clearTimeout(timer); }
  } catch { /* The portal session has already been revoked. */ }
  clearSupabaseLocalTokens();
  endAccount();
  announceSession(null);
  window.location.replace('/login?logged_out=1');
}
