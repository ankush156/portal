import {apiFetch} from './lib/api';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, dehydrate, hydrate } from '@tanstack/react-query';
import { ThemeProvider } from './context/ThemeContext';
import { App } from './App';
import './styles/tokens.css';
import './styles/sidebar.css';

export const RQ_CACHE_STORAGE_KEY = 'portal_rq_cache_v1';
const PERSIST_PREFIXES = new Set([
  'auth-me',
  'hierarchy',
  'filters-metadata',
  'pyq-meta',
  'pyq-sections',
  'dashboard-stats',
  'dashboard-insights',
  'dashboard-recent',
]);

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

try {
  const raw = sessionStorage.getItem(RQ_CACHE_STORAGE_KEY);
  if (raw) {
    const parsed = JSON.parse(raw);
    if (parsed && Date.now() - (parsed.ts || 0) < 30 * 60_000 && parsed.state) {
      hydrate(queryClient, parsed.state);
    } else {
      sessionStorage.removeItem(RQ_CACHE_STORAGE_KEY);
    }
  }
} catch {
  // Ignore corrupted storage
}

let persistTimer = null;
queryClient.getQueryCache().subscribe(() => {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const state = dehydrate(queryClient, {
        shouldDehydrateQuery: (q) =>
          q.state.status === 'success' && PERSIST_PREFIXES.has(String(q.queryKey?.[0] || '')),
      });
      sessionStorage.setItem(RQ_CACHE_STORAGE_KEY, JSON.stringify({ ts: Date.now(), state }));
    } catch {
      // Ignore storage quota errors
    }
  }, 400);
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <App />
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>
);

let checking=false;
async function checkLogin(){
  if(checking||location.pathname==='/login'||document.hidden)return;
  checking=true;
  try{await apiFetch('/api/auth/active',{cache:'no-store'})}catch{}finally{checking=false}
}
setInterval(checkLogin,15000);
document.addEventListener('visibilitychange',checkLogin);
window.addEventListener('online',checkLogin);
window.addEventListener('pageshow',e=>{if(e.persisted)checkLogin()});
