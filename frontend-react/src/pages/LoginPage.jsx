import { selectAccount } from '../lib/accountStorage';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff } from 'lucide-react';
import { validRecoverySession, announceSession, clearSupabaseLocalTokens, getSupabaseClient } from '../lib/supabase';
import '../styles/login.css';

function PasswordField({ id, value, onChange, autoComplete, minLength = 6, required = true }) {
  const [show, setShow] = useState(false);
  return (
    <div className="login-password-wrap">
      <input
        id={id}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        placeholder="••••••••"
        autoComplete={autoComplete}
        minLength={minLength}
        required={required}
      />
      <button
        type="button"
        className="login-toggle-pwd"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? 'Hide password' : 'Show password'}
        title={show ? 'Hide password' : 'Show password'}
      >
        {show ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}

async function saveBrowserCredential(email, password, name) {
  if (window.PasswordCredential && navigator.credentials?.store) {
    try {
      const cred = new window.PasswordCredential({ id: email, password, name: name || email });
      await navigator.credentials.store(cred);
    } catch (_) {}
  }
}

function takeInvite(key) {
  try {
    const value = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    return value;
  } catch { return null; }
}

export function LoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [mode, setMode] = useState('signin'); // 'signin' | 'signup' | 'forgot' | 'recovery'
  const [msg, setMsg] = useState({ text: '', type: '' });
  const [busy, setBusy] = useState(true);

  const [signinEmail, setSigninEmail] = useState('');
  const [signinPassword, setSigninPassword] = useState('');
  const [showResend, setShowResend] = useState(false);
  const [resending, setResending] = useState(false);
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState('');

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameHint, setUsernameHint] = useState({ text: '', type: '' });
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupConfirm, setSignupConfirm] = useState('');

  const [forgotEmail, setForgotEmail] = useState('');

  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');

  const supaRef = useRef(null);
  const recoveryUser = useRef(null);
  const pendingToken = useRef(null);
  const [initFailed, setInitFailed] = useState(false);
  const usernameTimerRef = useRef(null);

  function showMessage(text, type = 'error') {
    setMsg({ text, type });
  }

  function switchMode(next) {
    setMsg({ text: '', type: '' });
    setMode(next);
  }

  async function exchangeSession(accessToken, chosenUsername) {
    const res = await fetch('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ access_token: accessToken, username: chosenUsername }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      if (res.status === 409 && err.detail === 'Choose a different username.') {
        pendingToken.current = accessToken;
        setUsername('');
        switchMode('username');
        showMessage('That username is unavailable. Choose a new one to finish signing in.');
        setBusy(false);
        return;
      }
      throw new Error(err.detail || 'Failed to establish server session.');
    }
    try {
      sessionStorage.removeItem('portal_rq_cache_v1');
    } catch (_) {}
    queryClient.clear();
    const { resume, user } = await res.json();
    selectAccount(user.user_id);
    announceSession(user.user_id);
    const mockInvite = takeInvite('portal.mockInvite');
    if(mockInvite){
      navigate('/mock-tests#mockInvite='+encodeURIComponent(mockInvite),{replace:true});
      return;
    }
    const invite = takeInvite('portal.pendingInvite');
    if(invite){
      navigate('/companion/join/'+encodeURIComponent(invite),{replace:true});
      return;
    }
    if(resume){
      let state;
      try{
        const saved=await fetch('/api/auth/checkpoint',{cache:'no-store'}).then(r=>r.json());
        if(saved.checkpoint?.path===resume)state={owner:String(user.user_id),handoff:saved.checkpoint,elapsed:saved.elapsed,questions:saved.checkpoint.questions,begun:true};
      }catch{}
      navigate(resume,{replace:true,state});
    }else navigate('/',{replace:true});
  }

  async function checkUsernameAvailability(raw) {
    const val = raw.trim().toLowerCase();
    if (!val) {
      setUsernameHint({ text: '', type: '' });
      return { available: false, reason: 'Username is required.' };
    }
    if (val.length < 3) {
      setUsernameHint({ text: 'Minimum 3 characters.', type: 'err' });
      return { available: false, reason: 'Minimum 3 characters.' };
    }
    try {
      const res = await fetch(`/api/auth/check-username?username=${encodeURIComponent(val)}`);
      const data = await res.json();
      if (data.available) {
        setUsernameHint({ text: `@${val} is available`, type: 'ok' });
      } else {
        setUsernameHint({ text: data.reason || 'Username not available.', type: 'err' });
      }
      return data;
    } catch (_) {
      return { available: false, reason: 'Could not verify username.' };
    }
  }

  useEffect(() => {
    let mounted = true;
    const searchParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if(searchParams.has('replaced'))showMessage('You have been logged out because your account was accessed from another device.');
    try {
      if (hashParams.get('mockInvite')) sessionStorage.setItem('portal.mockInvite', hashParams.get('mockInvite'));
      if (hashParams.get('invite')) sessionStorage.setItem('portal.pendingInvite', hashParams.get('invite'));
    } catch { /* Storage may be unavailable in private browsing. */ }
    const wasLoggedOut = searchParams.get('logged_out') === '1';
    const urlError =
      hashParams.get('error_description') ||
      searchParams.get('error_description') ||
      hashParams.get('error') ||
      searchParams.get('error');
    const isRecoveryInUrl =
      hashParams.get('type') === 'recovery' || searchParams.get('type') === 'recovery';
    if (searchParams.has('expired')) showMessage('Your session expired. Please sign in again.');

    (async () => {
      try {
        const supa = await getSupabaseClient();
        if (!mounted) return;
        if (wasLoggedOut) {
          // Logout was already handled server-side. Do not revoke a newer tab's session.
          await supa.auth.initialize();
          clearSupabaseLocalTokens();
          if (!mounted) return;
          searchParams.delete('logged_out');
          searchParams.delete('replaced');
          searchParams.delete('expired');
          const cleanQuery = searchParams.toString();
          window.history.replaceState(window.history.state, document.title, cleanQuery ? `/login?${cleanQuery}` : '/login');
        }
        supaRef.current = supa;

        if (wasLoggedOut) return;
        const initialized = await supa.auth.initialize();
        if (!mounted) return;
        if (urlError || initialized.error) {
          if (isRecoveryInUrl) switchMode('forgot');
          showMessage(urlError || initialized.error.message);
          return;
        }
        const { data, error } = await supa.auth.getSession();
        if (!mounted) return;
        if (error) throw error;
        const session = data?.session;
        if (isRecoveryInUrl) {
          if (!validRecoverySession(hashParams, session)) {
            switchMode('forgot');
            showMessage('This reset link is invalid or expired. Request a new link.');
            return;
          }
          recoveryUser.current = session.user.id;
          switchMode('recovery');
        } else if (searchParams.has('code') && new URLSearchParams(location.search).has('code')) {
          showMessage('The sign-in link could not be verified. Please sign in again.');
        } else if (hashParams.has('access_token') && hashParams.get('access_token') !== session?.access_token) {
          showMessage('The sign-in link could not be verified. Please sign in again.');
        } else if (session?.access_token) {
          showMessage('Signing you in...', 'success');
          await exchangeSession(session.access_token);
        }
      } catch (err) {
        if (mounted) {
          setInitFailed(!supaRef.current);
          showMessage(supaRef.current ? err.message : 'Could not load sign-in. Refresh the page to retry.', 'error');
        }
      } finally {
        if (mounted && supaRef.current) setBusy(false);
      }
    })();

    return () => {
      mounted = false;
      if (usernameTimerRef.current) clearTimeout(usernameTimerRef.current);
    };
  }, []);

  async function handleGoogle() {
    const supa = supaRef.current;
    if (!supa) return;
    setMsg({ text: '', type: '' });
    setBusy(true);
    try {
      const { error } = await supa.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/login` },
      });
      if (error) throw error;
    } catch (error) {
      showMessage(error.message || 'Google sign-in failed.', 'error');
      setBusy(false);
    }
  }

  async function handleSignIn(e) {
    e.preventDefault();
    const supa = supaRef.current;
    if (!supa) return;
    setMsg({ text: '', type: '' });
    setShowResend(false);
    setBusy(true);
    const email = signinEmail.trim();
    try {
      const { data, error } = await supa.auth.signInWithPassword({ email, password: signinPassword });
      if (error) throw error;
      if (data?.session?.access_token) {
        await saveBrowserCredential(email, signinPassword, data.session.user?.user_metadata?.full_name || email);
        await exchangeSession(data.session.access_token);
      } else {
        throw new Error('No session returned from Supabase.');
      }
    } catch (err) {
      const text = err.message || 'Invalid email or password.';
      showMessage(text, 'error');
      if (text.toLowerCase().includes('confirm') && email) {
        setPendingConfirmEmail(email);
        setShowResend(true);
      }
      setBusy(false);
    }
  }

  async function handleResendConfirmation() {
    const supa = supaRef.current;
    if (!supa) return;
    const email = pendingConfirmEmail || signinEmail.trim() || signupEmail.trim();
    if (!email) {
      showMessage('Please enter your email address first.', 'error');
      return;
    }
    setResending(true);
    try {
      const { error } = await supa.auth.resend({
        type: 'signup',
        email,
        options: { emailRedirectTo: `${window.location.origin}/login` },
      });
      if (error) throw error;
      showMessage(`Confirmation email sent to ${email}.`, 'success');
    } catch (err) {
      showMessage(err.message || 'Could not resend confirmation email.', 'error');
    } finally {
      setResending(false);
    }
  }

  async function handleSignUp(e) {
    e.preventDefault();
    const supa = supaRef.current;
    if (!supa) return;
    setMsg({ text: '', type: '' });
    const fName = fullName.trim();
    const uName = username.trim().toLowerCase();
    const email = signupEmail.trim();
    if (!fName) {
      showMessage('Please enter your full name.', 'error');
      return;
    }
    if (signupPassword !== signupConfirm) {
      showMessage('Passwords do not match.', 'error');
      return;
    }
    setBusy(true);
    try {
      const check = await checkUsernameAvailability(uName);
      if (!check.available) throw new Error(check.reason || 'Please pick another username.');

      const { data, error } = await supa.auth.signUp({
        email,
        password: signupPassword,
        options: {
          data: { username: uName, full_name: fName },
          emailRedirectTo: `${window.location.origin}/login`,
        },
      });
      if (error) throw error;
      await saveBrowserCredential(email, signupPassword, fName);

      if (data?.session?.access_token) {
        await exchangeSession(data.session.access_token);
      } else {
        setPendingConfirmEmail(email);
        setSigninEmail(email);
        switchMode('signin');
        showMessage('Account created! Please confirm your email if required, then sign in.', 'success');
        setShowResend(true);
        setBusy(false);
      }
    } catch (err) {
      showMessage(err.message || 'Sign up failed.', 'error');
      setBusy(false);
    }
  }

  async function handleForgot(e) {
    e.preventDefault();
    const supa = supaRef.current;
    if (!supa) return;
    setMsg({ text: '', type: '' });
    setBusy(true);
    const email = forgotEmail.trim();
    try {
      const { error } = await supa.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/login?type=recovery`,
      });
      if (error) throw error;
      showMessage(`Password reset link sent to ${email}. Check your inbox (and spam folder).`, 'success');
    } catch (err) {
      showMessage(err.message || 'Could not send password reset email.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleRecovery(e) {
    e.preventDefault();
    const supa = supaRef.current;
    if (!supa) return;
    setMsg({ text: '', type: '' });
    if (recoveryPassword.length < 6) {
      showMessage('Password must be at least 6 characters.', 'error');
      return;
    }
    if (recoveryPassword !== recoveryConfirm) {
      showMessage('Passwords do not match.', 'error');
      return;
    }
    setBusy(true);
    try {
      const { data: current, error: sessionError } = await supa.auth.getSession();
      if (sessionError || !recoveryUser.current || current.session?.user?.id !== recoveryUser.current) {
        switchMode('forgot');
        throw new Error('Your reset link expired. Please request another one.');
      }
      const { data, error } = await supa.auth.updateUser({ password: recoveryPassword });
      if (error) throw error;
      clearSupabaseLocalTokens();
      showMessage('Password updated! Signing you in...', 'success');
      const { data: sess } = await supa.auth.getSession();
      if (sess?.session?.access_token) {
        if (data?.user?.email) await saveBrowserCredential(data.user.email, recoveryPassword, data.user.email);
        await exchangeSession(sess.session.access_token);
      } else {
        switchMode('signin');
        showMessage('Password updated! Please sign in with your new password.', 'success');
        setBusy(false);
      }
    } catch (err) {
      showMessage(err.message || 'Could not update password.', 'error');
      setBusy(false);
    }
  }

  const showAuthTabs = mode === 'signin' || mode === 'signup';

  return (
    <main className="login-page">
      <div className="login-wrapper">
        <div className="login-card">
          <div className="login-brand-header">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 3L1 9L12 15L21 10.09V17H23V9L12 3ZM12 12.8L3.4 8.1L12 3.4L20.6 8.1L12 12.8Z"
                fill="#2EBD66"
              />
            </svg>
            <div>
              <h1>Test Portal</h1>
              <p className="login-subtitle">Sign in to access your personal practice, mocks &amp; analytics</p>
            </div>
          </div>

          {msg.text && <div className={`login-auth-message ${msg.type}`}>{msg.text}</div>}

          {initFailed && (
            <button className="login-primary-btn" onClick={() => window.location.reload()}>Retry connection</button>
          )}

          {mode === 'username' && (
            <form onSubmit={async event => {
              event.preventDefault();
              setBusy(true);
              try {
                await exchangeSession(pendingToken.current, username.trim().toLowerCase());
              } catch (error) {
                showMessage(error.message);
                setBusy(false);
              }
            }}>
              <div className="login-form-group">
                <label htmlFor="alternate-username">Choose a username</label>
                <input id="alternate-username" value={username} required pattern="[a-zA-Z0-9_.\-]{3,30}"
                  onChange={event => setUsername(event.target.value)} />
              </div>
              <button className="login-primary-btn" disabled={busy}>Finish signing in</button>
            </form>
          )}

          {showAuthTabs && (
            <>
              <button type="button" className="login-google-btn" onClick={handleGoogle} disabled={busy}>
                <svg width="18" height="18" viewBox="0 0 48 48">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>Continue with Google</span>
              </button>

              <div className="login-divider">
                <span>or continue with email</span>
              </div>

              <div className="login-mode-tabs">
                <button
                  type="button"
                  className={`login-mode-tab${mode === 'signin' ? ' active' : ''}`}
                  onClick={() => switchMode('signin')}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  className={`login-mode-tab${mode === 'signup' ? ' active' : ''}`}
                  onClick={() => switchMode('signup')}
                >
                  Create Account
                </button>
              </div>
            </>
          )}

          {mode === 'signin' && (
            <form onSubmit={handleSignIn}>
              <div className="login-form-group">
                <label htmlFor="signin-email">Email</label>
                <input
                  id="signin-email"
                  type="email"
                  value={signinEmail}
                  onChange={(e) => { setSigninEmail(e.target.value); setPendingConfirmEmail(''); setShowResend(false); }}
                  placeholder="you@example.com"
                  required
                  autoComplete="username"
                />
              </div>

              <div className="login-form-group">
                <div className="login-label-row">
                  <label htmlFor="signin-password">Password</label>
                  <button
                    type="button"
                    className="login-link-btn"
                    onClick={() => {
                      if (signinEmail.trim()) setForgotEmail(signinEmail.trim());
                      switchMode('forgot');
                    }}
                  >
                    Forgot password?
                  </button>
                </div>
                <PasswordField
                  id="signin-password"
                  value={signinPassword}
                  onChange={(e) => setSigninPassword(e.target.value)}
                  autoComplete="current-password"
                />
              </div>

              <button type="submit" className="login-primary-btn" disabled={busy}>
                Sign In
              </button>

              {showResend && (
                <div className="login-secondary-row">
                  Didn&apos;t get the verification email?{' '}
                  <button
                    type="button"
                    className="login-link-btn"
                    onClick={handleResendConfirmation}
                    disabled={resending}
                  >
                    Resend confirmation
                  </button>
                </div>
              )}
            </form>
          )}

          {mode === 'signup' && (
            <form onSubmit={handleSignUp}>
              <div className="login-form-group">
                <label htmlFor="signup-full-name">Full Name</label>
                <input
                  id="signup-full-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  required
                  autoComplete="name"
                />
              </div>

              <div className="login-form-group">
                <label htmlFor="signup-username">Username</label>
                <input
                  id="signup-username"
                  type="text"
                  value={username}
                  onChange={(e) => {
                    const val = e.target.value;
                    setUsername(val);
                    if (usernameTimerRef.current) clearTimeout(usernameTimerRef.current);
                    usernameTimerRef.current = setTimeout(() => checkUsernameAvailability(val), 300);
                  }}
                  placeholder="e.g. ankush_01"
                  required
                  minLength={3}
                  maxLength={30}
                  autoComplete="off"
                />
                <div className={`login-field-hint${usernameHint.type ? ` ${usernameHint.type}` : ''}`}>
                  {usernameHint.text}
                </div>
              </div>

              <div className="login-form-group">
                <label htmlFor="signup-email">Email</label>
                <input
                  id="signup-email"
                  type="email"
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  autoComplete="email"
                />
              </div>

              <div className="login-form-group">
                <label htmlFor="signup-password">Password (min 6 chars)</label>
                <PasswordField
                  id="signup-password"
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                  autoComplete="new-password"
                />
              </div>

              <div className="login-form-group">
                <label htmlFor="signup-confirm">Confirm Password</label>
                <PasswordField
                  id="signup-confirm"
                  value={signupConfirm}
                  onChange={(e) => setSignupConfirm(e.target.value)}
                  autoComplete="new-password"
                />
              </div>

              <button type="submit" className="login-primary-btn" disabled={busy}>
                Create Account
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgot}>
              <div className="login-panel-title">Reset your password</div>
              <p className="login-panel-desc">
                Enter your email address and we will send you a link to reset your password.
              </p>

              <div className="login-form-group">
                <label htmlFor="forgot-email">Email</label>
                <input
                  id="forgot-email"
                  type="email"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  autoComplete="email"
                />
              </div>

              <button type="submit" className="login-primary-btn" disabled={busy}>
                Send Reset Link
              </button>

              <div className="login-secondary-row">
                <button type="button" className="login-link-btn" onClick={() => switchMode('signin')}>
                  &larr; Back to Sign In
                </button>
              </div>
            </form>
          )}

          {mode === 'recovery' && (
            <form onSubmit={handleRecovery}>
              <div className="login-panel-title">Set a new password</div>
              <p className="login-panel-desc">Choose a strong new password for your account.</p>

              <div className="login-form-group">
                <label htmlFor="recovery-pwd">New Password (min 6 chars)</label>
                <PasswordField
                  id="recovery-pwd"
                  value={recoveryPassword}
                  onChange={(e) => setRecoveryPassword(e.target.value)}
                  autoComplete="new-password"
                />
              </div>

              <div className="login-form-group">
                <label htmlFor="recovery-confirm">Confirm New Password</label>
                <PasswordField
                  id="recovery-confirm"
                  value={recoveryConfirm}
                  onChange={(e) => setRecoveryConfirm(e.target.value)}
                  autoComplete="new-password"
                />
              </div>

              <button type="submit" className="login-primary-btn" disabled={busy}>
                Update Password
              </button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
