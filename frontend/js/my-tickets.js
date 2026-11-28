// My tickets (Student): GET /api/registrations/me and DELETE /api/registrations/:id
requireLogin();

const pageMessage = document.querySelector('#page-message');
const body = document.querySelector('#tickets');

function cell(text) {
  const td = document.createElement('td');
  td.textContent = text ?? '';
  return td;
}

async function cancel(ticket) {
  if (!window.confirm('Cancel this registration? Your seat goes back to the pool.')) return;
  try {
    await apiRequest(`/api/registrations/${encodeURIComponent(ticket.id)}`, { method: 'DELETE' });
    showMessage(pageMessage, 'Registration cancelled. Your seat has been released.');
    load();
  } catch (error) {
    showMessage(pageMessage, error.message, true);
  }
}

function render(tickets) {
  body.replaceChildren();

  if (tickets.length === 0) {
    const tr = document.createElement('tr');
    const td = cell('You have no tickets yet.');
    td.colSpan = 6;
    tr.append(td);
    body.append(tr);
    return;
  }

  tickets.forEach((ticket) => {
    const tr = document.createElement('tr');
    const actions = document.createElement('td');

    if (ticket.status === 'registered' && !ticket.checkedInAt) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'small-button';
      button.textContent = 'Cancel';
      button.addEventListener('click', () => cancel(ticket));
      actions.append(button);
    }

    const title = ticket.event ? ticket.event.title : '(event removed)';
    const starts = ticket.event ? new Date(ticket.event.startsAt).toLocaleString() : '';
    const venue = ticket.event ? ticket.event.venue : '';
    const state = ticket.checkedInAt ? 'checked in' : ticket.status;

    tr.append(cell(title), cell(starts), cell(venue), cell(ticket.ticketCode), cell(state), actions);
    body.append(tr);
  });
}

async function load() {
  try {
    const tickets = await apiRequest('/api/registrations/me');
    if (tickets) render(tickets);
  } catch (error) {
    showMessage(pageMessage, error.message, true);
  }
}

load();
