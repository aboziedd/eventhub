# frontend/

The website (HTML, CSS, plain JavaScript). It is uploaded to an **Amazon S3 bucket** (static website hosting on Floci)
and talks to the backend only through `fetch()` calls to API Gateway.

| Part | Owner |
|---|---|
| Shared layout, navigation bar, `js/api.js` (`apiRequest()` helper), login/sign-up pages | Adam |
| Profile, organiser request, admin pages (S1) | Adam |
| Organiser "My events", create/edit event form (S2a) | Adam |
| Event list, search/filter, event details, poster (S2b) | Mohamed |
| Register button, "My tickets", attendee list, check-in (S3) | Mohamed |

Nothing in this folder may be secret: every visitor can read it.
