// Check-in desk (Organiser/Admin): POST /api/checkin and GET /api/events/:id/registrations
requireLogin();

const checkinForm = document.querySelector('#checkin-form');
const ticketInput = document.querySelector('#ticketCode');
const pageMessage = document.querySelector('#page-message');

const attendeesForm = document.querySelector('#attendees-form');
const eventPicker = document.querySelector('#eventPicker');
const attendeesMessage = document.querySelector('#attendees-message');
const attendeesBody = document.querySelector('#attendees');

function cell(text) {
  const td = document.createElement('td');
  td.textContent = text ?? '';
  return td;
}

checkinForm.addEventListener('submit', async (submitEvent) => {
  submitEvent.preventDefault();
  const ticketCode = ticketInput.value.trim().toUpperCase();

  try {
    const result = await apiRequest('/api/checkin', {
      method: 'POST', body: JSON.stringify({ ticketCode })
    });
    if (!result) return;
    showMessage(pageMessage, `Checked in at ${new Date(result.checkedInAt).toLocaleTimeString()}.`);
    ticketInput.value = '';
    if (eventPicker.value) loadAttendees();
  } catch (error) {
    // "This ticket has already been used." / "No ticket matches that code."
    showMessage(pageMessage, error.message, true);
  }
});

async function loadMyEvents() {
  try {
    const events = await apiRequest('/api/events/mine');
    if (!events) return;
    eventPicker.replaceChildren();
    if (events.length === 0) {
      eventPicker.append(new Option('You have no events yet', ''));
      return;
    }
    events.forEach((event) => eventPicker.append(new Option(event.title, event.id)));
  } catch (error) {
    showMessage(attendeesMessage, error.message, true);
  }
}

async function loadAttendees() {
  const eventId = eventPicker.value;
  if (!eventId) return;
  try {
    const attendees = await apiRequest(`/api/events/${encodeURIComponent(eventId)}/registrations`);
    if (!attendees) return;
    attendeesMessage.textContent = `${attendees.length} registered.`;
    attendeesMessage.className = 'message';
    attendeesBody.replaceChildren();

    attendees.forEach((attendee, index) => {
      const tr = document.createElement('tr');
      tr.append(
        cell(String(index + 1)),
        cell(attendee.ticketCode),
        cell(new Date(attendee.createdAt).toLocaleString()),
        cell(attendee.checkedInAt ? new Date(attendee.checkedInAt).toLocaleTimeString() : 'not yet')
      );
      attendeesBody.append(tr);
    });
  } catch (error) {
    showMessage(attendeesMessage, error.message, true);   // 404 if the event is not yours
  }
}

attendeesForm.addEventListener('submit', (submitEvent) => {
  submitEvent.preventDefault();
  loadAttendees();
});

loadMyEvents();
