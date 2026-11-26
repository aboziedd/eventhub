// Create (POST /api/events) or edit (PUT /api/events/:id) an event.
// event-form.html          -> new event
// event-form.html?id=...   -> edit that event
requireLogin();

const form = document.querySelector('#event-form');
const formMessage = document.querySelector('#form-message');
const eventId = new URLSearchParams(window.location.search).get('id');

// <input type="datetime-local"> uses local time without a time zone: convert both ways
function toLocalInput(iso) {
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(value) {
  return value ? new Date(value).toISOString() : '';
}

// Edit mode: load the event from "my events" and fill in the form
async function loadEvent() {
  document.querySelector('#form-title').textContent = 'Edit event';
  try {
    const events = await apiRequest('/api/events/mine');
    const event = events && events.find((e) => e.id === eventId);
    if (!event) {
      showMessage(formMessage, 'Event not found in your events.', true);
      form.hidden = true;
      return;
    }
    document.querySelector('#title').value = event.title;
    document.querySelector('#description').value = event.description;
    document.querySelector('#category').value = event.categoryId;
    document.querySelector('#venue').value = event.venue;
    document.querySelector('#starts').value = toLocalInput(event.startsAt);
    document.querySelector('#ends').value = toLocalInput(event.endsAt);
    document.querySelector('#capacity').value = event.capacity;
  } catch (error) {
    showMessage(formMessage, error.message, true);
  }
}

// Quick checks for a friendly message. The API checks everything again.
function checkForm(e) {
  if (e.title.length < 3) return 'Title must have at least 3 characters.';
  if (e.description.length < 10) return 'Description must have at least 10 characters.';
  if (e.venue.length < 2) return 'Please enter the venue.';
  if (!e.startsAt || !e.endsAt) return 'Please choose the start and end time.';
  if (new Date(e.startsAt) <= new Date()) return 'The event must start in the future.';
  if (new Date(e.endsAt) <= new Date(e.startsAt)) return 'The end time must be after the start time.';
  if (!Number.isInteger(e.capacity) || e.capacity < 1 || e.capacity > 1000) return 'Capacity must be between 1 and 1000.';
  return null;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const payload = {
    title: document.querySelector('#title').value.trim(),
    description: document.querySelector('#description').value.trim(),
    categoryId: document.querySelector('#category').value,
    venue: document.querySelector('#venue').value.trim(),
    startsAt: fromLocalInput(document.querySelector('#starts').value),
    endsAt: fromLocalInput(document.querySelector('#ends').value),
    capacity: Number(document.querySelector('#capacity').value)
  };

  const problem = checkForm(payload);
  if (problem) {
    showMessage(formMessage, problem, true);
    return;
  }

  const button = form.querySelector('button');
  button.disabled = true;
  try {
    if (eventId) {
      await apiRequest(`/api/events/${encodeURIComponent(eventId)}`, { method: 'PUT', body: JSON.stringify(payload) });
    } else {
      await apiRequest('/api/events', { method: 'POST', body: JSON.stringify(payload) });
    }
    window.location.href = 'my-events.html';
  } catch (error) {
    showMessage(formMessage, error.message, true);
  } finally {
    button.disabled = false;
  }
});

if (eventId) {
  loadEvent();
}
