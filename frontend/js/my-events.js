// My events page (Organiser/Admin): GET /api/events/mine, PATCH /api/events/:id/status, DELETE /api/events/:id
requireLogin();

const pageMessage = document.querySelector('#page-message');
const eventsBody = document.querySelector('#events');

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

// Which buttons make sense for each status (the API checks the same rules)
function buttonsFor(event) {
  const buttons = [];
  if (event.status !== 'cancelled') {
    const edit = document.createElement('a');
    edit.className = 'small-link';
    edit.href = `event-form.html?id=${encodeURIComponent(event.id)}`;
    edit.textContent = 'Edit';
    buttons.push(edit);
  }
  if (event.status === 'draft') {
    buttons.push(actionButton('Publish', () => changeStatus(event, 'published')));
  }
  if (event.status === 'published') {
    buttons.push(actionButton('Unpublish', () => changeStatus(event, 'draft')));
  }
  if (event.status !== 'cancelled') {
    buttons.push(actionButton('Cancel', () => changeStatus(event, 'cancelled')));
  }
  buttons.push(actionButton('Delete', () => deleteEvent(event)));
  return buttons;
}

async function loadEvents() {
  try {
    const events = await apiRequest('/api/events/mine');
    if (!events) return;
    eventsBody.replaceChildren();

    if (events.length === 0) {
      const row = document.createElement('tr');
      const td = cell('You have no events yet.');
      td.colSpan = 6;
      row.append(td);
      eventsBody.append(row);
      return;
    }

    events.forEach((event) => {
      const row = document.createElement('tr');
      const actions = document.createElement('td');
      actions.append(...buttonsFor(event));
      row.append(
        cell(event.title),
        cell(new Date(event.startsAt).toLocaleString()),
        cell(event.venue),
        cell(`${event.registeredCount} / ${event.capacity}`),
        cell(event.status),
        actions
      );
      eventsBody.append(row);
    });
  } catch (error) {
    showMessage(pageMessage, error.message, true);   // e.g. a Student gets "You do not have permission to do this."
  }
}

async function changeStatus(event, status) {
  if (status === 'cancelled' && !window.confirm(`Cancel "${event.title}"? This cannot be undone.`)) {
    return;
  }
  try {
    await apiRequest(`/api/events/${encodeURIComponent(event.id)}/status`, {
      method: 'PATCH', body: JSON.stringify({ status })
    });
    showMessage(pageMessage, `"${event.title}" is now ${status}.`);
    loadEvents();
  } catch (error) {
    showMessage(pageMessage, error.message, true);
  }
}

async function deleteEvent(event) {
  if (!window.confirm(`Delete "${event.title}"? This cannot be undone.`)) {
    return;
  }
  try {
    await apiRequest(`/api/events/${encodeURIComponent(event.id)}`, { method: 'DELETE' });
    showMessage(pageMessage, `"${event.title}" was deleted.`);
    loadEvents();
  } catch (error) {
    showMessage(pageMessage, error.message, true);   // e.g. "Students are registered for this event..."
  }
}

loadEvents();
