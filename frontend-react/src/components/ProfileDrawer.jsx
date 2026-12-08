import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

export function ProfileDrawer({ open, onClose }) {
  const [user, setUser] = useState(null);
  const [editOpen, setEditOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [msg, setMsg] = useState({ text: '', type: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch('/api/auth/me')
      .then((d) => {
        if (d.user) {
          setUser(d.user);
          setFullName(d.user.name || '');
          setUsername(d.user.username || '');
          setPhone(d.user.phone || '');
        }
      })
      .catch(() => {});
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    setMsg({ text: '', type: '' });
    setSaving(true);
    try {
      const data = await apiFetch('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: fullName.trim(),
          username: username.trim().toLowerCase(),
          phone: phone.trim(),
        }),
      });
      setUser(data.user);
      setMsg({ text: 'Profile updated successfully!', type: 'ok' });
    } catch (err) {
      setMsg({ text: err.message || 'Update failed.', type: 'err' });
    } finally {
      setSaving(false);
    }
  }

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } finally {
      window.location.href = '/login';
    }
  }

  const initial = ((user?.name || user?.username || user?.email || 'U')[0] || 'U').toUpperCase();

  return (
    <>
      <div
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.35)',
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
          background: '#ffffff',
          color: '#0f172a',
          zIndex: 9999,
          boxShadow: '-8px 0 30px rgba(15, 23, 42, 0.15)',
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
            borderBottom: '1px solid #e2e8f0',
            marginBottom: 18,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: '50%',
                background: '#2ebd66',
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
              <div style={{ fontSize: 12, color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {user?.email || ''}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', fontSize: 22, color: '#64748b', cursor: 'pointer', padding: '4px 8px' }}
          >
            &times;
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            type="button"
            onClick={() => setEditOpen((o) => !o)}
            style={{
              width: '100%',
              textAlign: 'left',
              padding: '11px 14px',
              borderRadius: 10,
              border: '1px solid #e2e8f0',
              background: '#f8fafc',
              color: '#0f172a',
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            &#9998; Edit Profile
          </button>

          {editOpen && (
            <form onSubmit={handleSave} style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {msg.text && (
                <div
                  style={{
                    fontSize: 12,
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: msg.type === 'ok' ? '#f0fdf4' : '#fef2f2',
                    color: msg.type === 'ok' ? '#166534' : '#b91c1c',
                    border: `1px solid ${msg.type === 'ok' ? '#bbf7d0' : '#fecaca'}`,
                  }}
                >
                  {msg.text}
                </div>
              )}
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  style={{ width: '100%', padding: '9px 11px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 14 }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Username</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={30}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  style={{ width: '100%', padding: '9px 11px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 14 }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#475569', marginBottom: 4 }}>Phone Number</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. +91 9876543210"
                  style={{ width: '100%', padding: '9px 11px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 14 }}
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                style={{
                  width: '100%',
                  padding: 11,
                  border: 'none',
                  borderRadius: 10,
                  background: '#2ebd66',
                  color: '#fff',
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </form>
          )}

          <button
            type="button"
            onClick={handleLogout}
            style={{
              width: '100%',
              textAlign: 'left',
              padding: '11px 14px',
              borderRadius: 10,
              border: '1px solid #fecaca',
              background: '#fef2f2',
              color: '#dc2626',
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
              marginTop: 8,
            }}
          >
            &#8618; Logout
          </button>
        </div>
      </aside>
    </>
  );
}
