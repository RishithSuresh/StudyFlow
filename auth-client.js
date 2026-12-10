const API_BASE = window.STUDYFLOW_API_URL
  || (window.location.hostname === 'localhost' ? 'http://localhost:3000/api' : '/api');
const gate = document.querySelector('#auth-gate');
const form = document.querySelector('#auth-form');
const tabsEl = document.querySelector('#auth-tabs');
const eyebrowEl = document.querySelector('#auth-eyebrow');
const titleEl = document.querySelector('#auth-title');
const introEl = document.querySelector('#auth-intro');
const nameField = document.querySelector('#auth-name-field');
const nameInput = document.querySelector('#auth-name');
const emailField = document.querySelector('#auth-email-field');
const emailInput = document.querySelector('#auth-email');
const passwordField = document.querySelector('#auth-password-field');
const passwordLabel = document.querySelector('#auth-password-label');
const passwordInput = document.querySelector('#auth-password');
const confirmPasswordField = document.querySelector('#auth-confirm-password-field');
const confirmPasswordInput = document.querySelector('#auth-confirm-password');
const forgotRow = document.querySelector('#auth-forgot-row');
const forgotBtn = document.querySelector('#auth-forgot-btn');
const backToSignInBtn = document.querySelector('#auth-back-signin');
const modeButtons = [...document.querySelectorAll('[data-auth-mode]')];
const submit = document.querySelector('.auth-submit');
const error = document.querySelector('#auth-error');
const notice = document.querySelector('#auth-notice');
const status = document.querySelector('#auth-status');

let mode = 'signin';
let resetToken = '';

const MODE_COPY = {
  signin: {
    eyebrow: 'WELCOME TO STUDYFLOW',
    title: 'Make space for your progress.',
    intro: 'Create a private workspace for your subjects, tasks and focus sessions.',
    submit: 'Sign in'
  },
  signup: {
    eyebrow: 'WELCOME TO STUDYFLOW',
    title: 'Make space for your progress.',
    intro: 'Create a private workspace for your subjects, tasks and focus sessions.',
    submit: 'Create account'
  },
  forgot: {
    eyebrow: 'ACCOUNT RECOVERY',
    title: 'Reset your password.',
    intro: 'Enter your account email to receive a one-time link to choose a new password.',
    submit: 'Send reset link'
  },
  reset: {
    eyebrow: 'ACCOUNT RECOVERY',
    title: 'Choose a new password.',
    intro: 'Enter and confirm a new password (minimum 8 characters) to restore access.',
    submit: 'Update password'
  }
};

function showError(message) {
  notice.hidden = true;
  error.textContent = message;
  error.hidden = false;
}

function showNotice(message) {
  error.hidden = true;
  notice.textContent = message;
  notice.hidden = false;
}

function setMode(nextMode, options = {}) {
  mode = MODE_COPY[nextMode] ? nextMode : 'signin';
  const isSignin = mode === 'signin';
  const isSignup = mode === 'signup';
  const isForgot = mode === 'forgot';
  const isReset = mode === 'reset';

  const copy = MODE_COPY[mode];
  if (eyebrowEl) eyebrowEl.textContent = copy.eyebrow;
  if (titleEl) titleEl.textContent = copy.title;
  if (introEl) introEl.textContent = copy.intro;
  submit.textContent = copy.submit;

  if (tabsEl) tabsEl.hidden = isForgot || isReset;
  nameField.hidden = !isSignup;
  nameInput.required = isSignup;

  emailField.hidden = isReset;
  emailInput.required = !isReset;

  passwordField.hidden = isForgot;
  passwordInput.required = !isForgot;
  passwordInput.autocomplete = isSignin ? 'current-password' : 'new-password';
  if (isForgot) {
    passwordInput.value = '';
    confirmPasswordInput.value = '';
  }
  if (passwordLabel) passwordLabel.textContent = isReset ? 'New password' : 'Password';

  confirmPasswordField.hidden = !isReset;
  confirmPasswordInput.required = isReset;

  forgotRow.hidden = !isSignin;
  backToSignInBtn.hidden = !(isForgot || isReset);

  if (!options.preserveMessages) {
    error.hidden = true;
    notice.hidden = true;
  }

  modeButtons.forEach(button => button.classList.toggle('active', button.dataset.authMode === mode));
}

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || payload.error || 'The request could not be completed.');
  return payload;
}

function showApp() {
  document.title = 'StudyFlow — Study command centre';
  document.body.classList.remove('auth-pending', 'auth-required');
  gate.hidden = true;
}

function updateSidebarUserInfo(user) {
  if (!user) return;
  const sidebarName = document.querySelector('#sidebar-user-name');
  const sidebarEmail = document.querySelector('#sidebar-user-email');
  const sidebarAvatar = document.querySelector('#sidebar-profile .avatar');
  if (sidebarName && user.name) sidebarName.textContent = user.name;
  if (sidebarEmail && user.email) sidebarEmail.textContent = user.email;
  if (sidebarAvatar && user.name) {
    const initials = user.name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase() || 'SF';
    sidebarAvatar.textContent = initials;
  }
}

function announceAuthentication(user) {
  try {
    if (user) localStorage.setItem('studyflow_user', JSON.stringify(user));
  } catch {}
  updateSidebarUserInfo(user);
  showApp();
  window.dispatchEvent(new CustomEvent('studyflow:authenticated', { detail: { user } }));
}

function showGate(message) {
  document.title = 'StudyFlow — Sign in';
  document.body.classList.remove('auth-pending');
  document.body.classList.add('auth-required');
  gate.hidden = false;
  if (message) showError(message);
}

modeButtons.forEach(button => button.addEventListener('click', () => setMode(button.dataset.authMode)));

if (forgotBtn) {
  forgotBtn.addEventListener('click', () => {
    setMode('forgot');
    emailInput.focus();
  });
}

if (backToSignInBtn) {
  backToSignInBtn.addEventListener('click', () => {
    resetToken = '';
    passwordInput.value = '';
    confirmPasswordInput.value = '';
    setMode('signin');
    status.textContent = 'Your data is private to your account.';
  });
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  error.hidden = true;
  notice.hidden = true;
  submit.disabled = true;

  try {
    if (mode === 'forgot') {
      status.textContent = 'Sending password reset link…';
      const redirectTo = `${window.location.origin}${window.location.pathname}`;
      const result = await request('/auth/request-password-reset', {
        method: 'POST',
        body: JSON.stringify({
          email: emailInput.value.trim(),
          redirectTo
        })
      });
      showNotice(result.message || 'If an account with that email exists, check your email (or local server terminal in dev) for the reset link.');
      status.textContent = 'Check your inbox or local server console for the reset link.';
      return;
    }

    if (mode === 'reset') {
      const nextPassword = passwordInput.value;
      if (nextPassword !== confirmPasswordInput.value) {
        showError('Passwords do not match. Please enter the same password twice.');
        return;
      }
      if (!resetToken) {
        showError('Reset token is missing or expired. Please request a new reset link.');
        return;
      }
      status.textContent = 'Updating your password…';
      await request('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          token: resetToken,
          newPassword: nextPassword
        })
      });
      resetToken = '';
      passwordInput.value = '';
      confirmPasswordInput.value = '';
      setMode('signin', { preserveMessages: true });
      showNotice('Password updated successfully. You can now sign in with your new password.');
      status.textContent = 'Your data is private to your account.';
      return;
    }

    status.textContent = mode === 'signup' ? 'Creating your private workspace…' : 'Signing you in…';
    await request(mode === 'signup' ? '/auth/sign-up/email' : '/auth/sign-in/email', {
      method: 'POST',
      body: JSON.stringify({
        name: nameInput.value.trim(),
        email: emailInput.value.trim(),
        password: passwordInput.value
      })
    });
    const session = await request('/auth/get-session');
    announceAuthentication(session.user);
  } catch (requestError) {
    showError(requestError.message);
    status.textContent = 'Your data is private to your account.';
  } finally {
    submit.disabled = false;
  }
});

function consumeResetParamsFromUrl() {
  const url = new URL(window.location.href);
  const token = url.searchParams.get('token');
  const urlError = url.searchParams.get('error');
  if (!token && !urlError) return { token: '', urlError: '' };

  url.searchParams.delete('token');
  url.searchParams.delete('error');
  const nextUrl = `${url.pathname}${url.searchParams.toString() ? `?${url.searchParams.toString()}` : ''}${url.hash}`;
  window.history.replaceState({}, document.title, nextUrl);
  return { token: token || '', urlError: urlError || '' };
}

async function bootstrap() {
  const { token, urlError } = consumeResetParamsFromUrl();
  if (token) {
    resetToken = token;
    setMode('reset');
    showGate();
    passwordInput.focus();
    return;
  }

  if (urlError === 'INVALID_TOKEN') {
    setMode('forgot');
    showGate('Your password reset link is invalid or has expired. Please request a new one.');
    return;
  }

  try {
    const session = await request('/auth/get-session');
    if (session?.user) announceAuthentication(session.user);
    else showGate();
  } catch (requestError) {
    showGate('Connect the StudyFlow server to continue.');
    status.textContent = requestError.message;
  }
}

try {
  const cachedUser = localStorage.getItem('studyflow_user');
  if (cachedUser) {
    updateSidebarUserInfo(JSON.parse(cachedUser));
  }
} catch {}

setMode(mode);
bootstrap();
