// Profile page: GET /api/users/me (needs the login token)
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
  } catch (error) {
    showMessage(pageMessage, `Could not load your profile: ${error.message}`, true);
  }
}

loadProfile();
