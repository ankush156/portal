document.addEventListener('DOMContentLoaded', async () => {
  const msgBox = document.getElementById('auth-message');
  const googleBtn = document.getElementById('google-btn');
  const tabSignin = document.getElementById('tab-signin');
  const tabSignup = document.getElementById('tab-signup');
  const signinForm = document.getElementById('signin-form');
  const signupForm = document.getElementById('signup-form');
  const signinBtn = document.getElementById('signin-submit-btn');
  const signupBtn = document.getElementById('signup-submit-btn');

  const signinEmail = document.getElementById('signin-email');
  const signinPassword = document.getElementById('signin-password');
  const fullNameInput = document.getElementById('full-name');
  const usernameInput = document.getElementById('username');
  const usernameHint = document.getElementById('username-hint');
  const signupEmail = document.getElementById('signup-email');
  const signupPassword = document.getElementById('signup-password');

  let supa = null;
  let usernameTimer = null;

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
  }

  // Eye toggles for both password fields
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

  try {
    const cfgRes = await fetch('/api/auth/config');
    const cfg = await cfgRes.json();
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      showMessage('Server is missing SUPABASE_URL or SUPABASE_ANON_KEY configuration.');
      setBusy(true);
      return;
    }
    supa = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);

    const { data: sessionData, error: sessionErr } = await supa.auth.getSession();
    if (sessionErr) {
      showMessage(sessionErr.message);
    } else if (sessionData?.session?.access_token) {
      setBusy(true);
      showMessage('Signing you in...', 'success');
      await exchangeSession(sessionData.session.access_token);
      return;
    }
  } catch (err) {
    showMessage(err.message || 'Could not initialize authentication.');
    return;
  }

  tabSignin.addEventListener('click', () => {
    tabSignin.classList.add('active');
    tabSignup.classList.remove('active');
    signinForm.classList.remove('hidden');
    signupForm.classList.add('hidden');
    clearMessage();
  });

  tabSignup.addEventListener('click', () => {
    tabSignup.classList.add('active');
    tabSignin.classList.remove('active');
    signupForm.classList.remove('hidden');
    signinForm.classList.add('hidden');
    clearMessage();
  });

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
      showMessage(err.message || 'Sign in failed.');
      setBusy(false);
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

    try {
      if (!fullName) throw new Error('Full Name is required.');
      const check = await checkUsernameAvailability(username);
      if (!check.available) {
        throw new Error(check.reason || 'Please choose a valid, unique username.');
      }

      const { data, error } = await supa.auth.signUp({
        email,
        password,
        options: {
          data: { username, full_name: fullName },
        },
      });
      if (error) throw error;

      await saveBrowserCredential(email, password, fullName);
      if (data?.session?.access_token) {
        await exchangeSession(data.session.access_token);
      } else {
        showMessage(
          'Account created! Please confirm your email if required, then sign in.',
          'success'
        );
        setBusy(false);
      }
    } catch (err) {
      showMessage(err.message || 'Account creation failed.');
      setBusy(false);
    }
  });
});
