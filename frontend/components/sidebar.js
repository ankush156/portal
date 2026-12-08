document.addEventListener('DOMContentLoaded', () => {
  const sidebarContainer = document.getElementById('sidebar-container');
  if (!sidebarContainer) return;

  const sidebarHTML = `
    <div class="sidebar-logo">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="margin-right: 8px;">
        <path d="M12 3L1 9L12 15L21 10.09V17H23V9L12 3ZM12 12.8L3.4 8.1L12 3.4L20.6 8.1L12 12.8Z" fill="#2EBD66"/>
      </svg>
      Test Portal
    </div>
    
    <div class="sidebar-section-title">LEARN</div>
    <nav class="sidebar-nav">
      <a href="/" class="nav-item" data-path="/">
        <span class="nav-icon">&#8962;</span> Home
      </a>
      <a href="/bookmarks" class="nav-item" data-path="/bookmarks">
        <span class="nav-icon">&#128278;</span> Bookmarks
      </a>
    </nav>

    <div class="sidebar-section-title">TESTS</div>
    <nav class="sidebar-nav">
      <a href="/revision" class="nav-item" data-path="/revision">
        <span class="nav-icon">&#8635;</span> Revision
      </a>
      <a href="/attempted" class="nav-item" data-path="/attempted">
        <span class="nav-icon">&#10003;</span> Attempted tests
      </a>
      <a href="/previous-year" class="nav-item" data-path="/previous-year">
        <span class="nav-icon">&#128197;</span> Previous year
      </a>
      <a href="/practice" class="nav-item" data-path="/practice">
        <span class="nav-icon">&#128214;</span> Practice
      </a>
      <a href="/mock-tests" class="nav-item" data-path="/mock-tests">
        <span class="nav-icon">&#128221;</span> Mock Tests
      </a>
      <a href="/hand-pick" class="nav-item" data-path="/hand-pick">
        <span class="nav-icon">&#9997;</span> Hand Pick
      </a>
    </nav>

    <div class="sidebar-spacer"></div>

    <div id="sidebar-user-card" style="padding: 10px 14px; margin: 0 10px 8px; border-radius: 10px; background: rgba(46, 189, 102, 0.08); display: none;">
      <div id="sidebar-user-name" style="font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;"></div>
      <div id="sidebar-user-email" style="font-size: 11px; opacity: 0.72; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;"></div>
    </div>

    <nav class="sidebar-nav bottom-nav">
      <a href="#" class="nav-item">
        <span class="nav-icon">&#9881;</span> Settings
      </a>
      <a href="#" class="nav-item">
        <span class="nav-icon">&#63;</span> Support
      </a>
      <a href="#" id="sidebar-logout-btn" class="nav-item" style="color: #e11d48;">
        <span class="nav-icon">&#8618;</span> Logout
      </a>
    </nav>
  `;

  sidebarContainer.innerHTML = sidebarHTML;

  // Set active class based on current path
  const currentPath = window.location.pathname;
  const navItems = sidebarContainer.querySelectorAll('.nav-item');

  navItems.forEach(item => {
    item.classList.remove('active');
    const itemPath = item.getAttribute('data-path');
    if (itemPath) {
      if (itemPath === '/' && currentPath === '/') {
        item.classList.add('active');
      } else if (itemPath !== '/' && currentPath.startsWith(itemPath)) {
        item.classList.add('active');
      }
    }
  });

  // Load current user info
  fetch('/api/auth/me')
    .then(res => {
      if (res.status === 401) {
        window.location.href = '/login';
        return null;
      }
      return res.ok ? res.json() : null;
    })
    .then(data => {
      if (!data?.user) return;
      const card = document.getElementById('sidebar-user-card');
      const nameEl = document.getElementById('sidebar-user-name');
      const emailEl = document.getElementById('sidebar-user-email');
      if (card && nameEl && emailEl) {
        const uname = data.user.username || data.user.name || 'user';
        nameEl.textContent = `@${uname}`;
        emailEl.textContent = data.user.email || '';
        card.style.display = 'block';
      }
    })
    .catch(() => {});

  // Logout handler
  const logoutBtn = document.getElementById('sidebar-logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      try {
        await fetch('/api/auth/logout', { method: 'POST' });
      } catch (_) {}
      // Clear any Supabase client tokens in localStorage so /login doesn't auto-bounce
      try {
        Object.keys(localStorage).forEach((k) => {
          if (k.startsWith('sb-') && k.endsWith('-auth-token')) {
            localStorage.removeItem(k);
          }
        });
      } catch (_) {}
      window.location.href = '/login';
    });
  }
});
