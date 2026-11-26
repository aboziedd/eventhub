// Profile page: view and edit my account, and ask to become an organiser.
// GET/PATCH /api/users/me, POST /api/organiser-requests, GET /api/organiser-requests/me
requireLogin();

const pageMessage = document.querySelector('#page-message');

async function loadProfile() {
  try {
    const me = await apiRequest('/api/users/me');
    if (!me) return;   // apiRequest already sent the user to the login page

    document.querySelector('#p-name').textContent = me.name;
    document.querySelector('#p-email').textContent = me.email;
    document.querySelector('#p-role').textContent = me.role;
    document.querySelector('#p-created').textContent = new Date(me.createdAt).toLocaleDateString();
    document.querySelector('#new-name').value = me.name;

    if (me.role === 'Student') {
      document.querySelector('#organiser-panel').hidden = false;
      loadMyRequests();
    }
  } catch (error) {
    showMessage(pageMessage, `Could not load your profile: ${error.message}`, true);
  }
}

// --- Change name ---
const nameForm = document.querySelector('#name-form');
const nameMessage = document.querySelector('#name-message');

nameForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = document.querySelector('#new-name').value.trim();
  if (name.length < 2) {
    showMessage(nameMessage, 'Please enter your full name.', true);
    return;
  }
  try {
    const me = await apiRequest('/api/users/me', { method: 'PATCH', body: JSON.stringify({ name }) });
    document.querySelector('#p-name').textContent = me.name;
    // Keep the name in the menu up to date
    saveSession(getToken(), { ...getUser(), name: me.name });
    showMessage(nameMessage, 'Name saved.');
  } catch (error) {
    showMessage(nameMessage, error.message, true);
  }
});

// --- Change password ---
const passwordForm = document.querySelector('#password-form');
const passwordMessage = document.querySelector('#password-message');

passwordForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const currentPassword = document.querySelector('#current-password').value;
  const newPassword = document.querySelector('#new-password').value;
  if (!currentPassword || newPassword.length < 8) {
    showMessage(passwordMessage, 'Enter your current password and a new one of at least 8 characters.', true);
    return;
  }
  try {
    await apiRequest('/api/users/me', { method: 'PATCH', body: JSON.stringify({ currentPassword, newPassword }) });
    passwordForm.reset();
    showMessage(passwordMessage, 'Password changed.');
  } catch (error) {
    showMessage(passwordMessage, error.message, true);   // e.g. "Current password is incorrect."
  }
});

// --- Organiser request (Students only) ---
const requestForm = document.querySelector('#request-form');
const requestMessage = document.querySelector('#request-message');
const myRequests = document.querySelector('#my-requests');

async function loadMyRequests() {
  try {
    const requests = await apiRequest('/api/organiser-requests/me');
    myRequests.replaceChildren();
    requests.forEach((r) => {
      const line = document.createElement('p');
      line.textContent = `${r.clubName}: ${r.status} (sent ${new Date(r.createdAt).toLocaleDateString()})`;
      myRequests.append(line);
    });
    // Hide the form while a request is waiting (the API also refuses a second one)
    requestForm.hidden = requests.some((r) => r.status === 'pending');
    if (requests.some((r) => r.status === 'approved')) {
      showMessage(requestMessage, 'Approved! Log out and log in again to get organiser access.');
    }
  } catch (error) {
    showMessage(requestMessage, error.message, true);
  }
}

requestForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const clubName = document.querySelector('#club-name').value.trim();
  const reason = document.querySelector('#reason').value.trim();
  if (clubName.length < 2 || reason.length < 10) {
    showMessage(requestMessage, 'Enter the club name and a reason of at least 10 characters.', true);
    return;
  }
  try {
    await apiRequest('/api/organiser-requests', { method: 'POST', body: JSON.stringify({ clubName, reason }) });
    requestForm.reset();
    showMessage(requestMessage, 'Request sent. An admin will review it.');
    loadMyRequests();
  } catch (error) {
    showMessage(requestMessage, error.message, true);
  }
});

loadProfile();
