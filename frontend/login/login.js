document.addEventListener('DOMContentLoaded', async () => {
  const msgBox = document.getElementById('auth-message');
  const googleBtn = document.getElementById('google-btn');
  const dividerEl = document.querySelector('.divider');
  const modeTabsEl = document.querySelector('.mode-tabs');
  const tabSignin = document.getElementById('tab-signin');
  const tabSignup = document.getElementById('tab-signup');
  const signinForm = document.getElementById('signin-form');
  const signupForm = document.getElementById('signup-form');
  const forgotForm = document.getElementById('forgot-form');
  const recoveryForm = document.getElementById('recovery-form');

  const signinBtn = document.getElementById('signin-submit-btn');
  const signupBtn = document.getElementById('signup-submit-btn');
  const forgotBtn = document.getElementById('forgot-submit-btn');
  const recoveryBtn = document.getElementById('recovery-submit-btn');

  const signinEmail = document.getElementById('signin-email');
  const signinPassword = document.getElementById('signin-password');
  const fullNameInput = document.getElementById('full-name');
  const usernameInput = document.getElementById('username');
  const usernameHint = document.getElementById('username-hint');
  const signupEmail = document.getElementById('signup-email');
  const signupPassword = document.getElementById('signup-password');
  const signupConfirmPassword = document.getElementById('signup-confirm-password');

  const forgotPasswordLink = document.getElementById('forgot-password-link');
  const backToSigninBtn = document.getElementById('back-to-signin-btn');
  const forgotEmail = document.getElementById('forgot-email');
  const recoveryPassword = document.getElementById('recovery-password');
  const recoveryConfirmPassword = document.getElementById('recovery-confirm-password');

  const resendWrap = document.getElementById('resend-wrap');
  const resendConfirmBtn = document.getElementById('resend-confirm-btn');

  let supa = null;
  let usernameTimer = null;
  let pendingConfirmEmail = '';

  function showMessage(text, type = 'error') {
    msgBox.textContent = text;
    msgBox.className = `auth-message ${type}`;
  }

  function clearMessage() {
    msgBox.className = 'auth-message hidden';
    msgBox.textContent = '';
  }

  function setBusy(busy) {
    googleBtn.disabled = busy;
    signinBtn.disabled = busy;
    signupBtn.disabled = busy;
    if (forgotBtn) forgotBtn.disabled = busy;
    if (recoveryBtn) recoveryBtn.disabled = busy;
  }

  function clearSupabaseLocalTokens() {
    try {
      Object.keys(localStorage).forEach((k) => {
        if (k.startsWith('sb-') && k.includes('-auth-token')) {
          localStorage.removeItem(k);
        }
      });
    } catch (_) {}
  }

  function showMode(mode) {
    clearMessage();
    const isAuthTab = mode === 'signin' || mode === 'signup';
    googleBtn.classList.toggle('hidden', !isAuthTab);
    dividerEl.classList.toggle('hidden', !isAuthTab);
    modeTabsEl.classList.toggle('hidden', !isAuthTab);

    signinForm.classList.toggle('hidden', mode !== 'signin');
    signupForm.classList.toggle('hidden', mode !== 'signup');
    forgotForm.classList.toggle('hidden', mode !== 'forgot');
    recoveryForm.classList.toggle('hidden', mode !== 'recovery');

    tabSignin.classList.toggle('active', mode === 'signin');
    tabSignup.classList.toggle('active', mode === 'signup');
  }

  // Eye toggles for all password fields
  document.querySelectorAll('.toggle-password-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      if (!input) return;
      const isHidden = input.type === 'password';
      input.type = isHidden ? 'text' : 'password';
      btn.querySelector('.eye-open').classList.toggle('hidden', isHidden);
      btn.querySelector('.eye-closed').classList.toggle('hidden', !isHidden);
      btn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
      btn.setAttribute('title', isHidden ? 'Hide password' : 'Show password');
    });
  });

  async function checkUsernameAvailability(raw) {
    const val = raw.trim().toLowerCase();
    if (!val) {
      usernameHint.textContent = '';
      usernameHint.className = 'field-hint';
      return { available: false, reason: 'Username is required.' };
    }
    if (val.length < 3) {
      usernameHint.textContent = 'Minimum 3 characters.';
      usernameHint.className = 'field-hint err';
      return { available: false, reason: 'Minimum 3 characters.' };
    }
    try {
      const res = await fetch(`/api/auth/check-username?username=${encodeURIComponent(val)}`);
      const data = await res.json();
      if (data.available) {
        usernameHint.textContent = `@${val} is available`;
        usernameHint.className = 'field-hint ok';
      } else {
        usernameHint.textContent = data.reason || 'Username not available.';
        usernameHint.className = 'field-hint err';
      }
      return data;
    } catch {
      return { available: false, reason: 'Could not verify username.' };
    }
  }

  usernameInput.addEventListener('input', () => {
    clearTimeout(usernameTimer);
    usernameTimer = setTimeout(() => {
      checkUsernameAvailability(usernameInput.value);
    }, 300);
  });

  async function saveBrowserCredential(email, password, name) {
    try {
      if (window.PasswordCredential && navigator.credentials?.store) {
        const cred = new window.PasswordCredential({
          id: email,
          password,
          name: name || email,
        });
        await navigator.credentials.store(cred);
      }
    } catch (_) {
      // Ignore if browser restricts Credential Management API
    }
  }

  async function exchangeSession(accessToken) {
    const res = await fetch('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ access_token: accessToken }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.detail || 'Failed to establish server session.');
    }
    window.location.href = '/';
  }

  // Parse URL query & hash params before initializing Supabase
  const searchParams = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const wasLoggedOut = searchParams.get('logged_out') === '1';
  const urlError =
    hashParams.get('error_description') ||
    searchParams.get('error_description') ||
    hashParams.get('error') ||
    searchParams.get('error');
  const isRecoveryInUrl =
    hashParams.get('type') === 'recovery' || searchParams.get('type') === 'recovery';
  const hasPkceCode = searchParams.has('code');

  if (wasLoggedOut) {
    clearSupabaseLocalTokens();
    searchParams.delete('logged_out');
    const cleanQuery = searchParams.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}`);
  }

  try {
    const cfgRes = await fetch('/api/auth/config');
    const cfg = await cfgRes.json();
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      showMessage('Server is missing SUPABASE_URL or SUPABASE_ANON_KEY configuration.');
      setBusy(true);
      return;
    }
    supa = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);

    if (wasLoggedOut) {
      await supa.auth.signOut({ scope: 'local' }).catch(() => {});
      clearSupabaseLocalTokens();
    }

    if (urlError) {
      showMessage(decodeURIComponent(urlError.replace(/\+/g, ' ')));
    }

    let inRecoveryFlow = isRecoveryInUrl;
    supa.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        inRecoveryFlow = true;
        showMode('recovery');
      }
    });

    if (inRecoveryFlow) {
      showMode('recovery');
      await supa.auth.getSession();
    } else if (hasPkceCode && !wasLoggedOut) {
      const { data: sessionData, error: sessionErr } = await supa.auth.getSession();
      if (sessionErr) {
        showMessage(sessionErr.message);
      } else if (inRecoveryFlow) {
        showMode('recovery');
      } else if (sessionData?.session?.access_token) {
        setBusy(true);
        showMessage('Signing you in...', 'success');
        await exchangeSession(sessionData.session.access_token);
        return;
      }
    } else if (!wasLoggedOut) {
      const { data: sessionData, error: sessionErr } = await supa.auth.getSession();
      if (sessionErr) {
        showMessage(sessionErr.message);
      } else if (sessionData?.session?.access_token && !inRecoveryFlow) {
        setBusy(true);
        showMessage('Signing you in...', 'success');
        await exchangeSession(sessionData.session.access_token);
        return;
      }
    }
  } catch (err) {
    showMessage(err.message || 'Could not initialize authentication.');
    return;
  }

  tabSignin.addEventListener('click', () => showMode('signin'));
  tabSignup.addEventListener('click', () => showMode('signup'));

  forgotPasswordLink.addEventListener('click', () => {
    forgotEmail.value = signinEmail.value.trim();
    showMode('forgot');
  });

  backToSigninBtn.addEventListener('click', () => showMode('signin'));

  googleBtn.addEventListener('click', async () => {
    if (!supa) return;
    clearMessage();
    setBusy(true);
    const { error } = await supa.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/login`,
      },
    });
    if (error) {
      showMessage(error.message);
      setBusy(false);
    }
  });

  signinForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supa) return;
    clearMessage();
    resendWrap.classList.add('hidden');
    setBusy(true);

    const email = signinEmail.value.trim();
    const password = signinPassword.value;

    try {
      const { data, error } = await supa.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (data?.session?.access_token) {
        await saveBrowserCredential(email, password);
        await exchangeSession(data.session.access_token);
      } else {
        throw new Error('No session returned from Supabase.');
      }
    } catch (err) {
      const msg = err.message || 'Sign in failed.';
      showMessage(msg);
      if (msg.toLowerCase().includes('confirm') && email) {
        pendingConfirmEmail = email;
        resendWrap.classList.remove('hidden');
      }
      setBusy(false);
    }
  });

  resendConfirmBtn.addEventListener('click', async () => {
    if (!supa) return;
    const email = (pendingConfirmEmail || signinEmail.value || signupEmail.value).trim();
    if (!email) {
      showMessage('Please enter your email address first.');
      return;
    }
    resendConfirmBtn.disabled = true;
    try {
      const { error } = await supa.auth.resend({
        type: 'signup',
        email,
        options: { emailRedirectTo: `${window.location.origin}/login` },
      });
      if (error) throw error;
      showMessage(`Confirmation email sent to ${email}.`, 'success');
    } catch (err) {
      showMessage(err.message || 'Could not resend confirmation email.');
    } finally {
      resendConfirmBtn.disabled = false;
    }
  });

  signupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supa) return;
    clearMessage();
    setBusy(true);

    const fullName = fullNameInput.value.trim();
    const username = usernameInput.value.trim().toLowerCase();
    const email = signupEmail.value.trim();
    const password = signupPassword.value;
    const confirmPassword = signupConfirmPassword.value;

    try {
      if (!fullName) throw new Error('Full Name is required.');
      if (password !== confirmPassword) {
        throw new Error('Passwords do not match.');
      }
      const check = await checkUsernameAvailability(username);
      if (!check.available) {
        throw new Error(check.reason || 'Please choose a valid, unique username.');
      }

      const { data, error } = await supa.auth.signUp({
        email,
        password,
        options: {
          data: { username, full_name: fullName },
          emailRedirectTo: `${window.location.origin}/login`,
        },
      });
      if (error) throw error;

      await saveBrowserCredential(email, password, fullName);
      if (data?.session?.access_token) {
        await exchangeSession(data.session.access_token);
      } else {
        pendingConfirmEmail = email;
        showMessage(
          'Account created! Please confirm your email if required, then sign in.',
          'success'
        );
        resendWrap.classList.remove('hidden');
        setBusy(false);
      }
    } catch (err) {
      showMessage(err.message || 'Account creation failed.');
      setBusy(false);
    }
  });

  forgotForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supa) return;
    clearMessage();
    setBusy(true);

    const email = forgotEmail.value.trim();
    try {
      const { error } = await supa.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/login?type=recovery`,
      });
      if (error) throw error;
      showMessage(
        `Password reset link sent to ${email}. Check your inbox (and spam folder).`,
        'success'
      );
    } catch (err) {
      showMessage(err.message || 'Could not send reset email.');
    } finally {
      setBusy(false);
    }
  });

  recoveryForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supa) return;
    clearMessage();
    setBusy(true);

    const newPassword = recoveryPassword.value;
    const confirmPassword = recoveryConfirmPassword.value;

    try {
      if (newPassword.length < 6) {
        throw new Error('Password must be at least 6 characters.');
      }
      if (newPassword !== confirmPassword) {
        throw new Error('Passwords do not match.');
      }

      const { data, error } = await supa.auth.updateUser({ password: newPassword });
      if (error) throw error;

      showMessage('Password updated! Signing you in...', 'success');
      const { data: sessionData } = await supa.auth.getSession();
      if (sessionData?.session?.access_token) {
        if (data?.user?.email) {
          await saveBrowserCredential(data.user.email, newPassword);
        }
        await exchangeSession(sessionData.session.access_token);
      } else {
        showMode('signin');
        showMessage('Password updated! Please sign in with your new password.', 'success');
        setBusy(false);
      }
    } catch (err) {
      showMessage(err.message || 'Could not update password.');
      setBusy(false);
    }
  });
});
