// Shared helpers used by every page: calling the API and remembering who is logged in.
// API_BASE_URL comes from js/config.js (loaded first).

// The login token is kept in sessionStorage: it is removed when the browser tab is closed.
function getToken() {
  return sessionStorage.getItem('token');
}

function getUser() {
  const saved = sessionStorage.getItem('user');
  return saved ? JSON.parse(saved) : null;
}

function saveSession(token, user) {
  sessionStorage.setItem('token', token);
  sessionStorage.setItem('user', JSON.stringify(user));
}

function clearSession() {
  sessionStorage.removeItem('token');
  sessionStorage.removeItem('user');
}

// Send a request to the API, parse the JSON answer, and throw if the status is not 2xx.
// Adds "Authorization: Bearer <token>" automatically when the user is logged in.
async function apiRequest(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body) {
    headers['Content-Type'] = 'application/json';
  }
  const token = getToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers });

  let body = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    body = await response.json();
  }

  // Token missing or expired: forget it and send the user to the login page
  if (response.status === 401 && token) {
    clearSession();
    window.location.href = 'login.html?expired=1';
    return null;
  }

  if (!response.ok) {
    // API errors look like { error: { code, message } } (see docs/api-contract.md)
    const message = body?.error?.message || `Request failed (${response.status})`;
    throw new Error(message);
  }

  return body;
}

// Pages that need a logged-in user call this first. The real check is still done by the API.
function requireLogin() {
  if (!getToken()) {
    window.location.href = 'login.html';
  }
}

// Show a message under a form. textContent (never innerHTML) so text from the API can't run as code.
function showMessage(element, text, isError = false) {
  element.textContent = text;
  element.className = isError ? 'message error' : 'message success';
}
