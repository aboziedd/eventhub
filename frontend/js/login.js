// Login page: POST /api/auth/login, then keep the token for this browser tab
const loginForm = document.querySelector('#login-form');
const formMessage = document.querySelector('#form-message');

if (new URLSearchParams(window.location.search).has('expired')) {
  showMessage(formMessage, 'Your session has expired. Please log in again.', true);
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const email = document.querySelector('#email').value.trim();
  const password = document.querySelector('#password').value;
  if (!email || !password) {
    showMessage(formMessage, 'Please enter your email and password.', true);
    return;
  }

  const button = loginForm.querySelector('button');
  button.disabled = true;
  try {
    const result = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    saveSession(result.token, result.user);
    window.location.href = 'index.html';
  } catch (error) {
    // Wrong password, or 429 after too many tries: the API's message is shown as plain text
    showMessage(formMessage, error.message, true);
  } finally {
    button.disabled = false;
  }
});
