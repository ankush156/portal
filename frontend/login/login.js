document.addEventListener('DOMContentLoaded', async () => {
  const msgBox = document.getElementById('auth-message');
  const googleBtn = document.getElementById('google-btn');
  const form = document.getElementById('email-auth-form');
  const tabSignin = document.getElementById('tab-signin');
  const tabSignup = document.getElementById('tab-signup');
  const nameGroup = document.getElementById('name-group');
  const fullNameInput = document.getElementById('full-name');
  const emailInput = document.getElementById('email');
  const passwordInput = document.getElementById('password');
  const submitBtn = document.getElementById('submit-btn');

  let mode = 'signin';
  let supa = null;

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
    submitBtn.disabled = busy;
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

  // Load Supabase config from backend
  try {
    const cfgRes = await fetch('/api/auth/config');
    const cfg = await cfgRes.json();
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
      showMessage('Server is missing SUPABASE_URL or SUPABASE_ANON_KEY configuration.');
      setBusy(true);
      return;
    }
    supa = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);

    // Handle Google OAuth redirect back to /login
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
    mode = 'signin';
    tabSignin.classList.add('active');
    tabSignup.classList.remove('active');
    nameGroup.classList.add('hidden');
    submitBtn.textContent = 'Sign In';
    clearMessage();
  });

  tabSignup.addEventListener('click', () => {
    mode = 'signup';
    tabSignup.classList.add('active');
    tabSignin.classList.remove('active');
    nameGroup.classList.remove('hidden');
    submitBtn.textContent = 'Create Account';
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

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supa) return;
    clearMessage();
    setBusy(true);

    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const fullName = fullNameInput.value.trim();

    try {
      if (mode === 'signup') {
        const { data, error } = await supa.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: fullName || email.split('@')[0] },
          },
        });
        if (error) throw error;

        if (data?.session?.access_token) {
          await exchangeSession(data.session.access_token);
        } else {
          showMessage(
            'Account created! Please check your email to confirm your address, then sign in.',
            'success'
          );
          setBusy(false);
        }
      } else {
        const { data, error } = await supa.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
        if (data?.session?.access_token) {
          await exchangeSession(data.session.access_token);
        } else {
          throw new Error('No session returned from Supabase.');
        }
      }
    } catch (err) {
      showMessage(err.message || 'Authentication failed.');
      setBusy(false);
    }
  });
});
