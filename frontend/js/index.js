// Home page = the public event catalogue (S2b, Mohamed).
// Browsing needs no login: GET /api/events is open on purpose, so a visitor can see
// what is on before signing up. Everything below is built with textContent, never
// innerHTML, so an event title typed by an organiser can never run as script.
const welcome = document.querySelector('#welcome');
const list = document.querySelector('#events-list');
const user = getUser();

welcome.textContent = user
  ? `Welcome back, ${user.name}.`
  : 'Log in or sign up to register for events.';

// --- Search controls -------------------------------------------------------
const form = document.createElement('form');
form.className = 'search-bar';

const qInput = document.createElement('input');
qInput.type = 'search';
qInput.name = 'q';
qInput.placeholder = 'Search title or description';
qInput.maxLength = 100;          // the API refuses anything longer with 400
qInput.setAttribute('aria-label', 'Search events');

const categorySelect = document.createElement('select');
categorySelect.name = 'category';
categorySelect.setAttribute('aria-label', 'Category');

const dateInput = document.createElement('input');
dateInput.type = 'date';
dateInput.name = 'date';
dateInput.setAttribute('aria-label', 'On this date');

const sortSelect = document.createElement('select');
sortSelect.name = 'sort';
sortSelect.setAttribute('aria-label', 'Sort by');
[['date', 'Soonest first'], ['title', 'Title A-Z'], ['seats', 'Most seats left']]
  .forEach(([value, label]) => sortSelect.append(new Option(label, value)));

const searchButton = document.createElement('button');
searchButton.type = 'submit';
searchButton.textContent = 'Search';

const resetButton = document.createElement('button');
resetButton.type = 'button';
resetButton.className = 'link-button';
resetButton.textContent = 'Clear';

form.append(qInput, categorySelect, dateInput, sortSelect, searchButton, resetButton);

const message = document.createElement('p');
message.className = 'message';
message.setAttribute('aria-live', 'polite');

const results = document.createElement('div');
results.className = 'event-grid';

list.append(form, message, results);

// --- Rendering -------------------------------------------------------------
function line(className, text) {
  const p = document.createElement('p');
  p.className = className;
  p.textContent = text;
  return p;
}

function card(event) {
  const article = document.createElement('article');
  article.className = 'event-card';

  const heading = document.createElement('h3');
  const link = document.createElement('a');
  link.href = `event.html?id=${encodeURIComponent(event.id)}`;
  link.textContent = event.title;
  heading.append(link);

  const when = new Date(event.startsAt).toLocaleString();
  const seats = event.seatsLeft > 0 ? `${event.seatsLeft} seats left` : 'Fully booked';

  article.append(
    heading,
    line('event-when', `${when} - ${event.venue}`),
    line('event-seats', seats)
  );
  if (event.seatsLeft === 0) article.classList.add('is-full');
  return article;
}

function render(events) {
  results.replaceChildren();
  if (events.length === 0) {
    results.append(line('hint', 'No events match that search.'));
    return;
  }
  events.forEach((event) => results.append(card(event)));
}

// --- Loading ---------------------------------------------------------------
async function loadCategories() {
  categorySelect.append(new Option('All categories', ''));
  try {
    const categories = await apiRequest('/api/categories');
    (categories || []).forEach((category) =>
      categorySelect.append(new Option(category.name, category.id)));
  } catch {
    // The list still works without the filter, so a failure here is not worth an error banner
  }
}

async function loadEvents() {
  // Only non-empty filters are sent, so the API never sees "category=" and answers 400
  const params = new URLSearchParams();
  if (qInput.value.trim()) params.set('q', qInput.value.trim());
  if (categorySelect.value) params.set('category', categorySelect.value);
  if (dateInput.value) params.set('date', dateInput.value);
  params.set('sort', sortSelect.value);

  try {
    const events = await apiRequest(`/api/events?${params.toString()}`);
    if (!events) return;
    message.textContent = '';
    render(events);
  } catch (error) {
    showMessage(message, error.message, true);
  }
}

form.addEventListener('submit', (submitEvent) => {
  submitEvent.preventDefault();
  loadEvents();
});

resetButton.addEventListener('click', () => {
  form.reset();
  loadEvents();
});

loadCategories().then(loadEvents);
