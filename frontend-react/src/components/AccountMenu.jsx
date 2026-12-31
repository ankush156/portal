import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import '../styles/account_menu.css';

export function AccountMenu() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const wrapRef = useRef(null);

  const { data: meData } = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => apiFetch('/api/auth/me'),
    staleTime: 15 * 60_000,
  });

  const user = meData?.user || null;
  const userInitial = ((user?.name || user?.username || user?.email || 'U')[0] || 'U').toUpperCase();

  useEffect(() => {
    function handleOutside(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    function handleKey(e) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  async function handleSignOut() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const { logoutUser } = await import('../lib/supabase');
      await logoutUser();
    } catch {
      setLoggingOut(false);
      window.alert('Could not confirm sign-out. Check your connection and try again.');
    }
  }

  return (
    <div className="portal-account-wrap" ref={wrapRef}>
      <button
        type="button"
        className="portal-avatar-ring"
        title="Profile & Account"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="portal-avatar-inner">
          {user?.avatar_url ? (
            <img src={user.avatar_url} alt={user.name || 'Avatar'} />
          ) : (
            userInitial
          )}
        </span>
      </button>

      {open && (
        <div className="portal-account-popover">
          <div className="portal-acc-close-row">
            <button
              type="button"
              className="portal-acc-close-btn"
              title="Close"
              onClick={() => setOpen(false)}
            >
              &times;
            </button>
          </div>

          <div className="portal-acc-card">
            <div className="portal-acc-av-lg">
              <div className="portal-acc-av-in">
                {user?.avatar_url ? (
                  <img src={user.avatar_url} alt={user.name || 'Avatar'} />
                ) : (
                  userInitial
                )}
              </div>
              <button
                type="button"
                className="portal-acc-pencil"
                title="Edit Profile"
                onClick={() => {
                  setOpen(false);
                  navigate('/profile');
                }}
              >
                &#9998;
              </button>
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>{user?.name || 'User'}</div>
              <div
                style={{
                  fontSize: 12.5,
                  color: 'var(--acc-muted)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {user?.email || `@${user?.username || 'user'}`}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="portal-acc-menu-btn"
            onClick={() => {
              setOpen(false);
              navigate('/profile');
            }}
          >
            <span>&#9998;</span>
            <span>Manage Account &amp; Password</span>
          </button>

          <button
            type="button"
            className="portal-acc-menu-btn"
            style={{ color: 'var(--acc-rose)' }}
            onClick={handleSignOut}
            disabled={loggingOut}
          >
            <span>&#8618;</span>
            <span>{loggingOut ? 'Signing out...' : 'Sign out'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
