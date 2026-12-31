import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, Lock, User } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { getSupabaseClient, logoutUser } from '../lib/supabase';
import { useTheme } from '../context/ThemeContext';
import '../styles/profile.css';

function PasswordInput({ id, value, onChange, placeholder, autoComplete, minLength = 6, required = true }) {
  const [show, setShow] = useState(false);
  return (
    <div className="profile-pwd-wrap">
      <input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        placeholder={placeholder || '••••••••'}
        autoComplete={autoComplete}
        minLength={minLength}
        required={required}
      />
      <button
        type="button"
        className="profile-eye-btn"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? 'Hide password' : 'Show password'}
        title={show ? 'Hide password' : 'Show password'}
      >
        {show ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </div>
  );
}

export function ProfilePage() {
  const { isDark, toggleTheme } = useTheme();
  const queryClient = useQueryClient();

  // Profile fields
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [profileMsg, setProfileMsg] = useState({ text: '', type: '' });
  const [savingProfile, setSavingProfile] = useState(false);

  // Supabase auth / password state
  const [supaReady, setSupaReady] = useState(false);
  const [hasSupaSession, setHasSupaSession] = useState(false);
  const [hasPasswordProvider, setHasPasswordProvider] = useState(true);
  const [providers, setProviders] = useState([]);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdMsg, setPwdMsg] = useState({ text: '', type: '' });
  const [savingPwd, setSavingPwd] = useState(false);

  const { data: meData, isLoading: loading } = useQuery({
    queryKey: ['auth-me'],
    queryFn: () => apiFetch('/api/auth/me'),
    staleTime: 15 * 60_000,
  });
  const user = meData?.user || null;

  useEffect(() => {
    if (user) {
      setFullName(user.name || '');
      setUsername(user.username || '');
      setPhone(user.phone || '');
    }
  }, [user]);

  useEffect(() => {
    let active = true;

    async function loadSupa() {
      try {
        const supa = await getSupabaseClient();
        const { data: userData } = await supa.auth.getUser();
        if (active && userData?.user?.id && userData.user.id === user?.supabase_uid) {
          const u = userData.user;
          const appProviders = u.app_metadata?.providers || [];
          const idProviders = (u.identities || []).map((i) => i.provider);
          const allProviders = Array.from(new Set([...appProviders, ...idProviders]));
          setProviders(allProviders);
          setHasPasswordProvider(allProviders.includes('email'));
          setHasSupaSession(true);
        }
      } catch (_) {
        // No active Supabase session in localStorage
      } finally {
        if (active) {
          setSupaReady(true);
        }
      }
    }

    setHasSupaSession(false);
    setSupaReady(false);
    if (user) loadSupa();
    return () => {
      active = false;
    };
  }, [user?.supabase_uid]);

  async function handleProfileSave(e) {
    e.preventDefault();
    setProfileMsg({ text: '', type: '' });
    setSavingProfile(true);
    try {
      const data = await apiFetch('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          full_name: fullName.trim(),
          username: username.trim().toLowerCase(),
          phone: phone.trim(),
        }),
      });
      queryClient.setQueryData(['auth-me'], { user: data.user });
      queryClient.invalidateQueries({ queryKey: ['auth-me'], refetchType: 'none' });
      setProfileMsg({ text: 'Profile updated successfully!', type: 'ok' });
    } catch (err) {
      setProfileMsg({ text: err.message || 'Could not update profile.', type: 'err' });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handlePasswordSave(e) {
    e.preventDefault();
    setPwdMsg({ text: '', type: '' });

    if (newPassword.length < 6) {
      setPwdMsg({ text: 'New password must be at least 6 characters.', type: 'err' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdMsg({ text: 'New password and rewritten password do not match.', type: 'err' });
      return;
    }
    if (hasPasswordProvider && newPassword === currentPassword) {
      setPwdMsg({ text: 'New password must be different from your current password.', type: 'err' });
      return;
    }

    setSavingPwd(true);
    try {
      const supa = await getSupabaseClient();

      const {data: current} = await supa.auth.getUser();
      if (!current?.user?.id || current.user.id !== user?.supabase_uid) {
        setHasSupaSession(false);
        return;
      }
      const { error: updateErr } = await supa.auth.updateUser({
        ...(hasPasswordProvider ? {current_password: currentPassword} : {}),
        password: newPassword,
      });
      if (updateErr) {
        throw updateErr;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setHasPasswordProvider(true);
      if (!providers.includes('email')) {
        setProviders((prev) => [...prev, 'email']);
      }
      setPwdMsg({
        text: hasPasswordProvider
          ? 'Password updated successfully!'
          : 'Password set successfully! You can now sign in with email & password as well.',
        type: 'ok',
      });
    } catch (err) {
      setPwdMsg({ text: err.message || 'Could not update password.', type: 'err' });
    } finally {
      setSavingPwd(false);
    }
  }

  const initial = ((user?.name || user?.username || user?.email || 'U')[0] || 'U').toUpperCase();

  return (
    <div className="profile-page">
      <div className="profile-topbar">
        <div className="profile-topbar-title">Account &amp; Profile</div>
        <div className="profile-topbar-actions">
          <button id="theme-toggle" className="profile-theme-btn" type="button" onClick={toggleTheme}>
            <span>{isDark ? '☀️' : '🌙'}</span>
            <span>{isDark ? 'Light Mode' : 'Dark Mode'}</span>
          </button>
          <button type="button" className="profile-logout-btn" onClick={() => logoutUser().catch(() => window.alert('Could not confirm sign-out. Please retry.'))}>
            &#8618; Logout
          </button>
        </div>
      </div>

      <div className="profile-content">
        <div className="profile-hero-card">
          <div className="profile-hero-left">
            <div className="profile-avatar-lg">
              {user?.avatar_url ? (
                <img src={user.avatar_url} alt={user?.name || 'Avatar'} />
              ) : (
                initial
              )}
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="profile-hero-name">{user?.name || 'Loading...'}</div>
              <div className="profile-hero-meta">
                @{user?.username || 'user'} {user?.email ? `• ${user.email}` : ''}
              </div>
            </div>
          </div>

          <div className="profile-provider-badges">
            {providers.map((p) => (
              <span key={p} className="profile-badge">
                {p === 'google' ? 'Google Connected' : p === 'email' ? 'Email & Password' : p}
              </span>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="profile-card">Loading profile...</div>
        ) : (
          <div className="profile-grid">
            <section className="profile-card">
              <div className="profile-card-header">
                <div className="profile-card-icon">
                  <User size={18} />
                </div>
                <h2 className="profile-card-title">Edit Profile</h2>
              </div>
              <p className="profile-card-subtitle">
                Update your display name, username, and phone number.
              </p>

              <form className="profile-form" onSubmit={handleProfileSave}>
                {profileMsg.text && (
                  <div className={`profile-alert ${profileMsg.type}`}>{profileMsg.text}</div>
                )}

                <div className="profile-field">
                  <label htmlFor="profile-email">Email Address</label>
                  <input id="profile-email" type="email" value={user?.email || ''} disabled />
                </div>

                <div className="profile-field">
                  <label htmlFor="profile-full-name">Full Name</label>
                  <input
                    id="profile-full-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </div>

                <div className="profile-field">
                  <label htmlFor="profile-username">Username</label>
                  <input
                    id="profile-username"
                    type="text"
                    required
                    minLength={3}
                    maxLength={30}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                  />
                </div>

                <div className="profile-field">
                  <label htmlFor="profile-phone">Phone Number</label>
                  <input
                    id="profile-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="e.g. +91 9876543210"
                  />
                </div>

                <button type="submit" className="profile-submit-btn" disabled={savingProfile}>
                  {savingProfile ? 'Saving...' : 'Save Profile'}
                </button>
              </form>
            </section>

            <section className="profile-card">
              <div className="profile-card-header">
                <div className="profile-card-icon">
                  <Lock size={18} />
                </div>
                <h2 className="profile-card-title">
                  {hasPasswordProvider ? 'Change Password' : 'Set Password'}
                </h2>
              </div>
              <p className="profile-card-subtitle">
                {hasPasswordProvider
                  ? 'Enter your current password and choose a new password.'
                  : 'You signed in with Google. Set a password below to also sign in with email & password.'}
              </p>

              {supaReady && !hasSupaSession ? (
                <div className="profile-form">
                  <div className="profile-alert info">
                    Your auth session needs a fresh sign-in before changing your password.
                  </div>
                  <button
                    type="button"
                    className="profile-submit-btn"
                    onClick={() => logoutUser().catch(() => window.alert('Could not confirm sign-out. Please retry.'))}
                  >
                    Sign Out &amp; Re-authenticate
                  </button>
                </div>
              ) : (
                <form className="profile-form" onSubmit={handlePasswordSave}>
                  {pwdMsg.text && (
                    <div className={`profile-alert ${pwdMsg.type}`}>{pwdMsg.text}</div>
                  )}

                  {hasPasswordProvider && (
                    <div className="profile-field">
                      <label htmlFor="current-password">Current Password</label>
                      <PasswordInput
                        id="current-password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        autoComplete="current-password"
                      />
                    </div>
                  )}

                  <div className="profile-field">
                    <label htmlFor="new-password">New Password</label>
                    <PasswordInput
                      id="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      autoComplete="new-password"
                    />
                  </div>

                  <div className="profile-field">
                    <label htmlFor="confirm-new-password">Rewrite New Password</label>
                    <PasswordInput
                      id="confirm-new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      autoComplete="new-password"
                    />
                  </div>

                  <button type="submit" className="profile-submit-btn" disabled={savingPwd}>
                    {savingPwd
                      ? 'Updating...'
                      : hasPasswordProvider
                        ? 'Update Password'
                        : 'Set Password'}
                  </button>
                </form>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
