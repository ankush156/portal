import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';

function ContentFallback() {
  return (
    <div style={{ padding: 28, color: 'var(--ink-3, #9aa0a6)', fontSize: 14 }}>
      Loading...
    </div>
  );
}

export function Layout() {
  return (
    <div className="layout">
      <Sidebar />
      <main className="main">
        <Suspense fallback={<ContentFallback />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
