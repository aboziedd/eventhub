# frontend/

The website (HTML, CSS, plain JavaScript). It is uploaded to the `eventhub-web` S3 bucket on Floci
with `bash infra/deploy-frontend.sh` and talks to the backend only through `fetch()` calls to API Gateway.

Open it at: **http://localhost:4566/eventhub-web/index.html**

## Files

| File | What it does | Owner |
|---|---|---|
| `css/style.css` | All styles | Adam |
| `js/config.js` | The API address only (filled in by the deploy script). Nothing secret | Adam |
| `js/api.js` | `apiRequest()` (adds the token, handles errors and expired logins), session helpers, `showMessage()` | Adam |
| `js/nav.js` | Navigation bar, changes when logged in, Log out button | Adam |
| `register.html` + `js/register.js` | Sign up | Adam |
| `login.html` + `js/login.js` | Log in, keeps the token in `sessionStorage` | Adam |
| `profile.html` + `js/profile.js` | My profile, change name/password, request organiser role | Adam |
| `my-events.html` + `js/my-events.js` | Organiser: my events with Publish / Unpublish / Cancel / Delete | Adam |
| `event-form.html` + `js/event-form.js` | Organiser: create or edit an event | Adam |
| `admin.html` + `js/admin.js` | Admin: approve/reject organiser requests, manage users, audit log | Adam |
| `index.html` + `js/index.js` | Home page; the event list (`#events-list`) is added by S2b | Adam / Mohamed |

Planned pages: organiser request, admin users and audit log, my events, create/edit event (Adam);
event list and details, my tickets, attendee list, check-in (Mohamed).

## Rules for every page

- Load the scripts in this order: `config.js`, `api.js`, `nav.js`, then the page script (all with `defer`).
- Keep the same `Content-Security-Policy` meta tag: no inline `<script>` or `onclick=""`, use `addEventListener`.
- Show text from the API with `textContent`, never `innerHTML`.
- Nothing in this folder may be secret: every visitor can read it.
