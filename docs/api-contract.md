# EventHub API contract

Rules every service follows, so the frontend and all Lambdas fit together.
Change this file (in a pull request) before changing any of these rules in code.

## Requests and responses

- All bodies are JSON. `POST`, `PUT` and `PATCH` must send `Content-Type: application/json`, otherwise **415**.
- Body that is not valid JSON → **400** `VALIDATION_ERROR`.
- Every error has the same shape:

```json
{ "error": { "code": "EVENT_NOT_FOUND", "message": "Event not found." } }
```

- `code` is UPPER_SNAKE_CASE. `message` is safe to show to the user (no stack traces, no internal details).
- Successful responses return the object or a list directly, e.g. `{ "id": "...", "title": "..." }` or `[ ... ]`.

## Status codes

| Code | When |
|---|---|
| 200 | OK (read, update) |
| 201 | Created (`POST` that creates something) |
| 204 | Deleted, no body |
| 400 | Invalid input (`VALIDATION_ERROR`) |
| 401 | Not logged in, token missing / invalid / expired (`UNAUTHENTICATED`) |
| 403 | Logged in but not allowed: wrong role or not the owner (`FORBIDDEN`) |
| 404 | Not found (`..._NOT_FOUND`). Also used instead of 403 when we should not reveal that a record exists |
| 409 | Conflict: duplicate email, already registered, event full (`..._CONFLICT`, `EVENT_FULL`, `ALREADY_REGISTERED`) |
| 415 | Body is not JSON |
| 429 | Too many attempts (`TOO_MANY_ATTEMPTS`) |
| 500 | Unexpected error (`INTERNAL_ERROR`), details only in the logs |

`{"message":"Not Found"}` (without `error`) comes from **API Gateway**: the route is not declared.

## Login token (JWT)

- Issued by `POST /api/auth/login` (S1, Adam). Signed with HS256 using the secret `eventhub/jwt-secret` from Secrets Manager.
- Valid for **1 hour**.
- Sent on every protected request as a header: `Authorization: Bearer <token>`
- Payload:

```json
{ "sub": "<user id>", "role": "Student", "name": "Mohamed", "iat": 1764000000, "exp": 1764003600 }
```

- `role` is one of `Student`, `Organiser`, `Admin`.
- The backend **always** takes the user id and role from the token (`req.user.id`, `req.user.role`), never from the URL or body.

## Shared middleware (S1, Adam: `backend/shared/`)

Every Lambda uses the same two checks:

```js
const { requireAuth, requireRole } = require('./shared/auth');

router.get('/registrations/me', requireAuth, requireRole('Student'), controller.myTickets);
```

- `requireAuth`: reads the token, checks signature and expiry, sets `req.user = { id, role, name }`. Fails with **401**.
- `requireRole(...roles)`: **403** if `req.user.role` is not in the list.
- Ownership (e.g. "this ticket belongs to me") is checked inside each service's own code.

Until `backend/shared/` exists, public routes (no login) can be built and tested.

## Ids and time

- Ids are UUIDs made by the server (`crypto.randomUUID()`), never sent by the client.
- Dates are ISO 8601 strings in UTC, e.g. `2026-12-10T14:00:00.000Z`.
- Every record has `createdAt`; records that change have `updatedAt`.

## Data owned by each service

| Table | Written by | Read by |
|---|---|---|
| users, organiser-requests, login-attempts | identity | identity; email-sender reads users (email and name only) |
| audit-logs | everyone (PutItem only) | identity (admin page) |
| events | events-manage | events-catalogue, registrations |
| events.registeredCount | registrations (seat counter only) | everyone |
| events.posterKey | events-catalogue (poster only) | everyone |
| categories | setup script (seed) | events-catalogue, events-manage |
| registrations | registrations | registrations, events-manage (delete check) |

### Event item (`eventhub-events`)

| Field | Type | Notes |
|---|---|---|
| id | string (UUID) | |
| organiserId | string | user id of the organiser, from the token |
| title | string | 3–100 characters |
| description | string | up to 2000 characters |
| categoryId | string | one of the seeded categories, e.g. `workshop` |
| venue | string | 2–100 characters |
| startsAt, endsAt | ISO string | in the future, `endsAt` after `startsAt` |
| capacity | number | 1–1000 |
| registeredCount | number | starts at 0, changed only by registrations |
| status | string | `draft`, `published`, `cancelled` |
| posterKey | string | optional, S3 key in `eventhub-posters` |
| createdAt, updatedAt | ISO string | |

Only `published` events are visible to the public. Drafts are visible to their organiser and Admins.
