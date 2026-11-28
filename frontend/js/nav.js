// Builds the navigation bar on every page.
// Links depend on who is logged in, but hiding a link is NOT security: the API checks every request.

function navLink(href, text) {
  const link = document.createElement('a');
  link.href = href;
  link.textContent = text;
  return link;
}

async function logout() {
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  } catch (error) {
    console.error(error);   // log out locally even if the API call fails
  }
  clearSession();
  window.location.href = 'login.html';
}

function buildNav() {
  const nav = document.querySelector('#main-nav');
  const user = getUser();

  nav.append(navLink('index.html', 'Events'));

  if (user) {
    nav.append(navLink('profile.html', 'My profile'));
    if (user.role === 'Student') {
      nav.append(navLink('my-tickets.html', 'My tickets'));
    }
    if (user.role === 'Organiser' || user.role === 'Admin') {
      nav.append(navLink('my-events.html', 'My events'));
      nav.append(navLink('checkin.html', 'Check in'));
    }
    if (user.role === 'Admin') {
      nav.append(navLink('admin.html', 'Admin'));
    }

    const who = document.createElement('span');
    who.className = 'nav-user';
    who.textContent = `${user.name} (${user.role})`;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'link-button';
    button.textContent = 'Log out';
    button.addEventListener('click', logout);

    nav.append(who, button);
  } else {
    nav.append(navLink('login.html', 'Log in'), navLink('register.html', 'Sign up'));
  }
}

buildNav();
