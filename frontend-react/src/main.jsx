import { selectAccount, endAccount, accountId } from './lib/accountStorage';
import {apiFetch} from './lib/api';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from './context/ThemeContext';
import { App } from './App';
import './styles/tokens.css';
import './styles/sidebar.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60_000,
      gcTime: 30 * 60_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

// Keep account data in memory only. Discard snapshots from older builds.
try { sessionStorage.removeItem('portal_rq_cache_v1'); } catch {}
window.addEventListener('storage', event => {
  if (event.key !== 'portal.session.change' || !event.newValue) return;
  endAccount();
  queryClient.clear();
  const { userId } = JSON.parse(event.newValue);
  window.location.replace(userId ? '/' : '/login?logged_out=1');
});

const root = createRoot(document.getElementById('root'));
async function start() {
  if (location.pathname !== '/login') {
    try {
      const account = await apiFetch('/api/auth/me', {cache:'no-store', signal:AbortSignal.timeout(12000)});
      if (!account?.user?.user_id) throw new Error('Missing account');
      selectAccount(account.user.user_id);
      queryClient.setQueryData(['auth-me'], account);
    } catch {
      root.render(<p>Could not load your account. <button onClick={start}>Retry</button></p>);
      return;
    }
  }
  root.render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>
  );
}
start();

let checking=false;
async function checkLogin(){
  if(checking||location.pathname==='/login'||document.hidden)return;
  checking=true;
  try {
    const { user_id } = await apiFetch('/api/auth/active', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (accountId() && user_id != null && accountId() !== String(user_id)) {
      endAccount();
      queryClient.clear();
      window.location.replace('/');
    }
  } catch { /* apiFetch redirects on 401. Retry network failures on the next check. */ }
  finally { checking = false; }
}
window.addEventListener('focus', checkLogin);
setInterval(checkLogin,15000);
document.addEventListener('visibilitychange',checkLogin);
window.addEventListener('online',checkLogin);
window.addEventListener('pageshow',e=>{if(e.persisted)checkLogin()});
