// Sign-up page: POST /api/auth/register
const registerForm = document.querySelector('#register-form');
const formMessage = document.querySelector('#form-message');

// Quick checks in the browser for a friendly message. The API checks everything again.
function checkForm(name, email, password) {
  if (name.length < 2) return 'Please enter your full name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Please enter a valid email address.';
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must have at least 8 characters, a letter and a number.';
  }
  return null;
}

registerForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const payload = {
    name: document.querySelector('#name').value.trim(),
    email: document.querySelector('#email').value.trim(),
    password: document.querySelector('#password').value
  };

  const problem = checkForm(payload.name, payload.email, payload.password);
  if (problem) {
    showMessage(formMessage, problem, true);
    return;
  }

  const button = registerForm.querySelector('button');
  button.disabled = true;
  try {
    await apiRequest('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) });
    showMessage(formMessage, 'Account created. You can now log in.');
    registerForm.reset();
    setTimeout(() => { window.location.href = 'login.html'; }, 1500);
  } catch (error) {
    showMessage(formMessage, error.message, true);   // e.g. "An account with this email already exists."
  } finally {
    button.disabled = false;
  }
});
