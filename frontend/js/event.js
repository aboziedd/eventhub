// Event detail page (S2b) with the Register button (S3).
// The page is readable without logging in; registering needs a Student token, and the
// API enforces that - hiding the button is convenience, not security.
const pageMessage = document.querySelector('#page-message');
const container = document.querySelector('#event-detail');

const eventId = new URLSearchParams(window.location.search).get('id');

function row(label, value) {
  const p = document.createElement('p');
  const strong = document.createElement('strong');
  strong.textContent = `${label}: `;
  p.append(strong, document.createTextNode(value));
  return p;
}

async function showPoster(parent) {
  // The posters bucket is private, so the API hands out a link that expires.
  try {
    const poster = await apiRequest(`/api/events/${encodeURIComponent(eventId)}/poster`);
    if (!poster || !poster.url) return;
    const img = document.createElement('img');
    img.className = 'event-poster';
    img.src = poster.url;
    img.alt = 'Event poster';
    parent.prepend(img);
  } catch {
    // No poster is the normal case, not an error worth showing
  }
}

async function register(event, button) {
  button.disabled = true;
  try {
    const ticket = await apiRequest(`/api/events/${encodeURIComponent(event.id)}/registrations`,
      { method: 'POST' });
    if (!ticket) return;
    showMessage(pageMessage,
      `You are registered. Your ticket code is ${ticket.ticketCode} - it is also on My tickets.`);
    load();
  } catch (error) {
    // "This event is fully booked." / "You are already registered for this event."
    showMessage(pageMessage, error.message, true);
    button.disabled = false;
  }
}

function render(event) {
  container.replaceChildren();

  const heading = document.createElement('h2');
  heading.textContent = event.title;

  const description = document.createElement('p');
  description.className = 'event-description';
  description.textContent = event.description || '';

  const facts = document.createElement('div');
  facts.className = 'event-facts';
  facts.append(
    row('Starts', new Date(event.startsAt).toLocaleString()),
    row('Ends', new Date(event.endsAt).toLocaleString()),
    row('Venue', event.venue),
    row('Seats left', `${event.seatsLeft} of ${event.capacity}`)
  );

  container.append(heading, description, facts);

  const user = getUser();
  if (!user) {
    const prompt = document.createElement('p');
    const link = document.createElement('a');
    link.href = 'login.html';
    link.textContent = 'Log in';
    prompt.append(link, document.createTextNode(' to register for this event.'));
    container.append(prompt);
  } else if (user.role === 'Student') {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = event.seatsLeft > 0 ? 'Register' : 'Fully booked';
    button.disabled = event.seatsLeft === 0;
    button.addEventListener('click', () => register(event, button));
    container.append(button);
  }

  showPoster(container);
}

async function load() {
  if (!eventId) {
    showMessage(pageMessage, 'No event was chosen.', true);
    return;
  }
  try {
    const event = await apiRequest(`/api/events/${encodeURIComponent(eventId)}`);
    if (event) render(event);
  } catch (error) {
    showMessage(pageMessage, error.message, true);   // 404 for a draft, same as a missing id
  }
}

load();
