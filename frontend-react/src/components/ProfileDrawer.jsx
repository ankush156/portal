import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { logoutUser } from '../lib/supabase';

export function ProfileDrawer({ open, onClose }) {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    apiFetch('/api/auth/me')
      .then((d) => {
        if (d.user) {
          setUser(d.user);
        }
      })
      .catch(() => {});
  }, []);

  function handleEditProfile() {
    onClose?.();
    navigate('/profile');
  }

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    await logoutUser();
  }

  const initial = ((user?.name || user?.username || user?.email || 'U')[0] || 'U').toUpperCase();

  return (
    <>
      <div
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.45)',
          zIndex: 9998,
          opacity: open ? 1 : 0,
          pointerEvents: open ? 'auto' : 'none',
          transition: 'opacity 0.2s',
        }}
      />
      <aside
        style={{
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          width: 340,
          maxWidth: '92vw',
          background: 'var(--surface)',
          color: 'var(--ink)',
          borderLeft: '1px solid var(--border)',
          zIndex: 9999,
          boxShadow: 'var(--shadow-hover)',
          transform: open ? 'translateX(0)' : 'translateX(100%)',
          transition: 'transform 0.25s ease',
          display: 'flex',
          flexDirection: 'column',
          padding: 24,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingBottom: 16,
            borderBottom: '1px solid var(--border)',
            marginBottom: 18,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: '50%',
                background: 'var(--accent)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: 17,
                flexShrink: 0,
              }}
            >
              {initial}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                @{user?.username || 'user'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--ink-3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {user?.email || ''}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{ background: 'none', border: 'none', fontSize: 22, color: 'var(--ink-3)', cursor: 'pointer', padding: '4px 8px' }}
          >
            &times;
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button
            type="button"
            onClick={handleEditProfile}
            style={{
              width: '100%',
              textAlign: 'left',
              padding: '11px 14px',
              borderRadius: 10,
              border: '1px solid var(--border)',
              background: 'var(--surface-soft)',
              color: 'var(--ink)',
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            &#9998; Edit Profile &amp; Password
          </button>

          <button
            type="button"
            disabled={loggingOut}
            onClick={handleLogout}
            style={{
              width: '100%',
              textAlign: 'left',
              padding: '11px 14px',
              borderRadius: 10,
              border: '1px solid rgba(239, 68, 68, 0.3)',
              background: 'var(--rose-soft)',
              color: 'var(--rose)',
              fontSize: 14,
              fontWeight: 600,
              cursor: loggingOut ? 'not-allowed' : 'pointer',
              opacity: loggingOut ? 0.7 : 1,
            }}
          >
            &#8618; {loggingOut ? 'Logging out...' : 'Logout'}
          </button>
        </div>
      </aside>
    </>
  );
}
