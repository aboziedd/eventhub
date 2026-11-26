// Home page. The event list itself is part of the catalogue service (S2b).
const welcome = document.querySelector('#welcome');
const user = getUser();

welcome.textContent = user
  ? `Welcome back, ${user.name}.`
  : 'Log in or sign up to register for events.';
