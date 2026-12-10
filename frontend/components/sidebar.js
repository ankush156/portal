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

    <nav class="sidebar-nav bottom-nav">
      <a href="#" class="nav-item">
        <span class="nav-icon">&#9881;</span> Settings
      </a>
      <a href="#" class="nav-item">
        <span class="nav-icon">&#63;</span> Support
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

  // Persist Exam Goal dropdown selection across pages
  const examSelect = document.getElementById('exam-goal');
  if (examSelect) {
    const savedGoal = localStorage.getItem('portal_exam_goal');
    if (savedGoal) {
      const match = Array.from(examSelect.options).find(o => o.value === savedGoal || o.text === savedGoal);
      if (match) examSelect.value = match.value;
    }
    examSelect.addEventListener('change', () => {
      localStorage.setItem('portal_exam_goal', examSelect.value);
    });
  }

  // Inject right-side Profile Drawer UI
  let currentUser = null;
  const avatarEl = document.querySelector('.avatar');

  function injectProfileDrawer() {
    if (document.getElementById('profile-drawer-backdrop')) return;

    const style = document.createElement('style');
    style.textContent = `
      .avatar { cursor: pointer; transition: transform 0.15s, box-shadow 0.15s; }
      .avatar:hover { transform: scale(1.05); box-shadow: 0 2px 8px rgba(46, 189, 102, 0.35); }
      .profile-drawer-backdrop {
        position: fixed; inset: 0; background: rgba(15, 23, 42, 0.35);
        z-index: 9998; opacity: 0; pointer-events: none; transition: opacity 0.2s;
      }
      .profile-drawer-backdrop.open { opacity: 1; pointer-events: auto; }
      .profile-drawer {
        position: fixed; top: 0; right: 0; bottom: 0; width: 340px; max-width: 92vw;
        background: #ffffff; color: #0f172a; z-index: 9999;
        box-shadow: -8px 0 30px rgba(15, 23, 42, 0.15);
        transform: translateX(100%); transition: transform 0.25s ease;
        display: flex; flex-direction: column; padding: 24px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      .profile-drawer.open { transform: translateX(0); }
      .pd-header {
        display: flex; align-items: center; justify-content: space-between;
        padding-bottom: 16px; border-bottom: 1px solid #e2e8f0; margin-bottom: 18px;
      }
      .pd-user-info { display: flex; align-items: center; gap: 12px; min-width: 0; }
      .pd-avatar-badge {
        width: 42px; height: 42px; border-radius: 50%; background: #2ebd66; color: #fff;
        display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 17px; flex-shrink: 0;
      }
      .pd-username { font-size: 16px; font-weight: 700; color: #0f172a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .pd-email { font-size: 12px; color: #64748b; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .pd-close-btn {
        background: none; border: none; font-size: 22px; color: #64748b;
        cursor: pointer; padding: 4px 8px; border-radius: 6px;
      }
      .pd-close-btn:hover { background: #f1f5f9; color: #0f172a; }
      .pd-actions { display: flex; flex-direction: column; gap: 8px; }
      .pd-menu-btn {
        width: 100%; text-align: left; padding: 11px 14px; border-radius: 10px;
        border: 1px solid #e2e8f0; background: #f8fafc; color: #0f172a;
        font-size: 14px; font-weight: 600; cursor: pointer; display: flex; align-items: center; gap: 10px;
      }
      .pd-menu-btn:hover { background: #f1f5f9; }
      .pd-menu-btn.danger { color: #dc2626; border-color: #fecaca; background: #fef2f2; margin-top: 8px; }
      .pd-menu-btn.danger:hover { background: #fee2e2; }
      .pd-edit-form { margin-top: 16px; display: none; flex-direction: column; gap: 12px; }
      .pd-edit-form.open { display: flex; }
      .pd-field label { display: block; font-size: 12px; font-weight: 600; color: #475569; margin-bottom: 4px; }
      .pd-field input {
        width: 100%; padding: 9px 11px; border: 1px solid #cbd5e1; border-radius: 8px;
        font-size: 14px; outline: none; box-sizing: border-box;
      }
      .pd-field input:focus { border-color: #2ebd66; }
      .pd-msg { font-size: 12px; padding: 8px 10px; border-radius: 8px; display: none; }
      .pd-msg.err { display: block; background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
      .pd-msg.ok { display: block; background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
      .pd-save-btn {
        width: 100%; padding: 11px; border: none; border-radius: 10px;
        background: #2ebd66; color: #fff; font-size: 14px; font-weight: 600; cursor: pointer;
      }
      .pd-save-btn:hover { background: #26a658; }
      .pd-save-btn:disabled { opacity: 0.65; cursor: not-allowed; }
    `;
    document.head.appendChild(style);

    const backdrop = document.createElement('div');
    backdrop.id = 'profile-drawer-backdrop';
    backdrop.className = 'profile-drawer-backdrop';

    const drawer = document.createElement('aside');
    drawer.id = 'profile-drawer';
    drawer.className = 'profile-drawer';
    drawer.innerHTML = `
      <div class="pd-header">
        <div class="pd-user-info">
          <div id="pd-avatar-badge" class="pd-avatar-badge">U</div>
          <div style="min-width:0;">
            <div id="pd-username" class="pd-username">@user</div>
            <div id="pd-email" class="pd-email"></div>
          </div>
        </div>
        <button id="pd-close-btn" class="pd-close-btn" type="button" aria-label="Close">&times;</button>
      </div>

      <div class="pd-actions">
        <button id="pd-edit-toggle-btn" class="pd-menu-btn" type="button">
          <span>&#9998;</span> Edit Profile
        </button>

        <form id="pd-edit-form" class="pd-edit-form">
          <div id="pd-msg" class="pd-msg"></div>
          <div class="pd-field">
            <label for="pd-full-name">Full Name</label>
            <input id="pd-full-name" type="text" required />
          </div>
          <div class="pd-field">
            <label for="pd-input-username">Username</label>
            <input id="pd-input-username" type="text" required minlength="3" maxlength="30" />
          </div>
          <div class="pd-field">
            <label for="pd-phone">Phone Number</label>
            <input id="pd-phone" type="tel" placeholder="e.g. +91 9876543210" />
          </div>
          <button id="pd-save-btn" class="pd-save-btn" type="submit">Save Changes</button>
        </form>

        <button id="pd-logout-btn" class="pd-menu-btn danger" type="button">
          <span>&#8618;</span> Logout
        </button>
      </div>
    `;

    document.body.appendChild(backdrop);
    document.body.appendChild(drawer);

    function closeDrawer() {
      backdrop.classList.remove('open');
      drawer.classList.remove('open');
    }

    function openDrawer() {
      if (currentUser) {
        document.getElementById('pd-full-name').value = currentUser.name || '';
        document.getElementById('pd-input-username').value = currentUser.username || '';
        document.getElementById('pd-phone').value = currentUser.phone || '';
      }
      backdrop.classList.add('open');
      drawer.classList.add('open');
    }

    backdrop.addEventListener('click', closeDrawer);
    document.getElementById('pd-close-btn').addEventListener('click', closeDrawer);

    if (avatarEl) {
      avatarEl.addEventListener('click', openDrawer);
    }

    document.getElementById('pd-edit-toggle-btn').addEventListener('click', () => {
      document.getElementById('pd-edit-form').classList.toggle('open');
    });

    document.getElementById('pd-edit-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = document.getElementById('pd-save-btn');
      const msgEl = document.getElementById('pd-msg');
      msgEl.className = 'pd-msg';
      saveBtn.disabled = true;

      try {
        const res = await fetch('/api/auth/profile', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            full_name: document.getElementById('pd-full-name').value.trim(),
            username: document.getElementById('pd-input-username').value.trim().toLowerCase(),
            phone: document.getElementById('pd-phone').value.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.detail || 'Could not update profile.');
        }
        currentUser = data.user;
        updateDrawerHeader(currentUser);
        msgEl.textContent = 'Profile updated successfully!';
        msgEl.className = 'pd-msg ok';
      } catch (err) {
        msgEl.textContent = err.message || 'Update failed.';
        msgEl.className = 'pd-msg err';
      } finally {
        saveBtn.disabled = false;
      }
    });

    document.getElementById('pd-logout-btn').addEventListener('click', async () => {
      try {
        await fetch('/api/auth/logout', { method: 'POST' });
      } catch (_) {}
      try {
        Object.keys(localStorage).forEach((k) => {
          if (k.startsWith('sb-') && k.includes('-auth-token')) {
            localStorage.removeItem(k);
          }
        });
      } catch (_) {}
      window.location.href = '/login?logged_out=1';
    });
  }

  function updateDrawerHeader(user) {
    if (!user) return;
    const uname = user.username || user.name || 'user';
    const badge = document.getElementById('pd-avatar-badge');
    const uEl = document.getElementById('pd-username');
    const eEl = document.getElementById('pd-email');
    if (badge) badge.textContent = uname.charAt(0).toUpperCase();
    if (uEl) uEl.textContent = `@${uname}`;
    if (eEl) eEl.textContent = user.email || '';
    if (avatarEl) avatarEl.title = `@${uname}`;
  }

  if (avatarEl) {
    injectProfileDrawer();
  }

  // Verify auth & load current user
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
      currentUser = data.user;
      updateDrawerHeader(currentUser);
    })
    .catch(() => {});
});
