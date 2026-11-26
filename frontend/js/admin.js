// Admin page: organiser requests, users, audit log. Every call goes to /api/admin/*,
// which the API only allows for the Admin role (403 for everyone else).
requireLogin();

const pageMessage = document.querySelector('#page-message');

// Small helpers to build table rows safely with textContent
function cell(text) {
  const td = document.createElement('td');
  td.textContent = text ?? '';
  return td;
}

function actionButton(text, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'small-button';
  button.textContent = text;
  button.addEventListener('click', onClick);
  return button;
}

// --- Organiser requests ---
async function loadRequests() {
  const box = document.querySelector('#requests');
  const requests = await apiRequest('/api/admin/organiser-requests?status=pending');
  box.replaceChildren();

  if (requests.length === 0) {
    box.textContent = 'No requests waiting.';
    return;
  }
  requests.forEach((r) => {
    const card = document.createElement('article');
    card.className = 'request-card';

    const title = document.createElement('h3');
    title.textContent = `${r.userName}: ${r.clubName}`;
    const reason = document.createElement('p');
    reason.textContent = r.reason;

    const approve = actionButton('Approve', () => decide(r.id, 'approved'));
    const reject = actionButton('Reject', () => decide(r.id, 'rejected'));
    card.append(title, reason, approve, reject);
    box.append(card);
  });
}

async function decide(id, decision) {
  try {
    await apiRequest(`/api/admin/organiser-requests/${encodeURIComponent(id)}`, {
      method: 'PATCH', body: JSON.stringify({ decision })
    });
    showMessage(pageMessage, `Request ${decision}.`);
    loadRequests();
    loadUsers();
  } catch (error) {
    showMessage(pageMessage, error.message, true);
  }
}

// --- Users ---
async function loadUsers() {
  const search = document.querySelector('#search').value.trim();
  const users = await apiRequest(`/api/admin/users?search=${encodeURIComponent(search)}`);
  const me = getUser();
  const body = document.querySelector('#users');
  body.replaceChildren();

  users.forEach((u) => {
    const row = document.createElement('tr');
    const actions = document.createElement('td');

    if (u.id !== me.id) {   // admins cannot change their own account (the API refuses too)
      const roleSelect = document.createElement('select');
      ['Student', 'Organiser', 'Admin'].forEach((role) => {
        const option = document.createElement('option');
        option.textContent = role;
        option.selected = role === u.role;
        roleSelect.append(option);
      });
      roleSelect.addEventListener('change', () => updateUser(u.id, { role: roleSelect.value }));

      const toggle = u.status === 'active'
        ? actionButton('Suspend', () => updateUser(u.id, { status: 'suspended' }))
        : actionButton('Reactivate', () => updateUser(u.id, { status: 'active' }));
      actions.append(roleSelect, toggle);
    } else {
      actions.textContent = '(you)';
    }

    row.append(cell(u.name), cell(u.email), cell(u.role), cell(u.status), actions);
    body.append(row);
  });
}

async function updateUser(id, changes) {
  try {
    await apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(changes) });
    showMessage(pageMessage, 'User updated.');
    loadUsers();
  } catch (error) {
    showMessage(pageMessage, error.message, true);
  }
}

document.querySelector('#search-form').addEventListener('submit', (event) => {
  event.preventDefault();
  loadUsers().catch((error) => showMessage(pageMessage, error.message, true));
});

// --- Audit log ---
async function loadAudit() {
  const action = document.querySelector('#audit-action').value;
  const from = document.querySelector('#audit-from').value;
  const query = new URLSearchParams();
  if (action) query.set('action', action);
  if (from) query.set('from', from);

  const entries = await apiRequest(`/api/admin/audit-logs?${query}`);
  const body = document.querySelector('#audit');
  body.replaceChildren();
  entries.forEach((e) => {
    const row = document.createElement('tr');
    row.append(
      cell(new Date(e.createdAt).toLocaleString()),
      cell(e.action),
      cell(e.actorId || '-'),
      cell(e.targetId || (e.details && e.details.email) || '-'),
      cell(e.ip)
    );
    body.append(row);
  });
}

document.querySelector('#audit-form').addEventListener('submit', (event) => {
  event.preventDefault();
  loadAudit().catch((error) => showMessage(pageMessage, error.message, true));
});

// Load everything. A non-admin gets "You do not have permission to do this." from the API.
Promise.all([loadRequests(), loadUsers(), loadAudit()])
  .catch((error) => showMessage(pageMessage, error.message, true));
