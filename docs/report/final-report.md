# EventHub – University Events Platform

**Cloud Computing and Cloud Security (26CSCN29H) – Final Phase report (technical evidence pack)**
**Group 45:** Adam Abozied (231330), Mohamed (245657)
**Repository:** https://github.com/aboziedd/eventhub

> Malak Hani (240684) did not take part in the Final Phase. Her service (S2 Event Management) was split
> between Adam (organiser side) and Mohamed (public catalogue side). The lecturer was informed by email.

---

## 1. Problem definition

**Problem.** BUE clubs announce their events (workshops, talks, competitions, trips) on WhatsApp groups and
Instagram stories, so many students never see them. Organisers cannot limit the number of attendees, check
people in at the door, or see who registered. Nobody can see who created, changed or cancelled an event.

**Users and roles.**

| Role | Who | What they do in EventHub |
|---|---|---|
| Student | Any BUE student (default role on sign up) | Browse and search events, register, see their tickets, cancel, ask to become an organiser |
| Organiser | Club or society member approved by an admin | Create, edit, publish, cancel and delete **their own** events, see attendees, check people in |
| Admin | Student Union / Student Affairs staff | Approve organisers, manage users (role, suspend), read the security audit log, manage any event |

**Expected benefit.** All events are in one place, an event cannot be overbooked (capacity is enforced by the
backend), organisers get a live attendee list and check-in by ticket code, and admins get an audit log of
who did what.

**Scope.**

| In scope | Out of scope (and why) |
|---|---|
| Accounts, login, three roles | Online payments: events are free, payments add financial risk |
| Create / edit / publish / cancel / delete / search events | Native mobile app: the website works on phones |
| Registration with capacity check, tickets, cancellation, check-in | Seat maps: university events use open seating |
| Confirmation email through an external email API | Login with the BUE student system: no access to it |
| Audit log, CloudWatch monitoring, deployment on Floci | More than one university |

---

## 2. Architecture diagram

Deployed on **Floci**, a local emulator of AWS (http://localhost:4566), using the same commands as real AWS.

```
                        ┌──────────────────────────── Floci (local AWS, us-east-1) ────────────────────────────┐
                        │                                                                                       │
  Browser ──1. GET page──►  Amazon S3  eventhub-web  (index.html, css/, js/)                                    │
     │                  │                                                                                       │
     └──2. fetch() + JWT ──► API Gateway HTTP API  eventhub-http-api  (only declared routes, stage $default)    │
                        │        │ 3. invoke (AWS_PROXY)                                                        │
                        │        ├──► Lambda eventhub-identity          (S1, Adam)   ─┐                          │
                        │        ├──► Lambda eventhub-events-manage     (S2a, Adam)  ─┤ 4. AWS SDK               │
                        │        ├──► Lambda eventhub-events-catalogue  (S2b, Mohamed)┤──► DynamoDB (7 tables)   │
                        │        └──► Lambda eventhub-registrations     (S3, Mohamed) ┘──► S3 eventhub-posters   │
                        │                          │ 5. email job                                                │
                        │                          ▼                                                             │
                        │                  SQS eventhub-email-queue ──► Lambda eventhub-email-sender ──6──────────┼──► Resend API
                        │                          (after 3 failures → eventhub-email-dlq)                (external)
                        │                                                                                       │
                        │  Secrets Manager: eventhub/jwt-secret, eventhub/resend-api-key                        │
                        │  IAM: one role + one least-privilege policy per Lambda                                │
                        │  CloudWatch Logs /aws/lambda/<function> + metric filters + alarm                       │
                        └───────────────────────────────────────────────────────────────────────────────────────┘
```

**Layers and how they talk**

| Layer | Cloud service | Talks to |
|---|---|---|
| Presentation | S3 static website (`eventhub-web`) | API Gateway with `fetch()` over HTTP, JSON bodies, `Authorization: Bearer <token>` |
| API / business logic | API Gateway HTTP API + 5 Lambda functions (Node.js 24, Express + `serverless-http`) | DynamoDB, S3, SQS and Secrets Manager through the AWS SDK, using the Lambda's own IAM role |
| Data | DynamoDB (7 tables), S3 (`eventhub-posters`) | Only reachable by the Lambdas; the browser never talks to the database |
| Async / external | SQS queue + `email-sender` Lambda → Resend email API | Registration does not wait for the email to be sent |
| Security / operations | Secrets Manager, IAM, CloudWatch Logs + metrics + alarm | Used by every Lambda |

The S2b, S3 and email-sender parts of the diagram are implemented as drawn. Two details worth noting:
the `eventhub-posters` bucket is reached only by `eventhub-events-catalogue` (uploads, and the signed links
that let a browser display a poster), and `eventhub-email-sender` is the one Lambda **not** behind API
Gateway: SQS invokes it directly (`infra/setup-email-trigger.sh`).

---

## 3. Service and API list, data model

Every service applies business rules, not only CRUD, and every service is connected to at least one other one
(shared login token, shared `events` table, email queue).

Error format for every service: `{ "error": { "code": "...", "message": "..." } }`.
`{"message":"Not Found"}` (no `error`) means API Gateway itself refused a route that is not declared.

### S1 Identity & Administration – Adam (`eventhub-identity`)

| Method | Endpoint | Validates | Status codes | Roles |
|---|---|---|---|---|
| POST | `/api/auth/register` | name 2–60, valid email, password 8–72 with a letter and a number, JSON body | 201, 400, 409, 415 | Public |
| POST | `/api/auth/login` | email and password present; 5 failures in 15 min → blocked | 200, 400, 401, 403 (suspended), 429 | Public |
| POST | `/api/auth/logout` | valid token | 204, 401 | Logged in |
| GET | `/api/users/me` | valid token | 200, 401, 404 | Logged in |
| PATCH | `/api/users/me` | name 2–60; new password rules; **current password must be correct** | 200, 400, 401 | Logged in |
| POST | `/api/organiser-requests` | club name 2–80, reason 10–500; only one pending request | 201, 400, 401, 403, 409 | Student |
| GET | `/api/organiser-requests/me` | valid token | 200, 401 | Logged in |
| GET | `/api/admin/organiser-requests?status=` | status is pending / approved / rejected | 200, 400, 401, 403 | Admin |
| PATCH | `/api/admin/organiser-requests/{id}` | decision approved / rejected; only decided once | 200, 400, 401, 403, 404, 409 | Admin |
| GET | `/api/admin/users?search=` | search ≤ 100 characters | 200, 400, 401, 403 | Admin |
| PATCH | `/api/admin/users/{id}` | role Student/Organiser/Admin, status active/suspended; not your own account | 200, 400, 401, 403, 404 | Admin |
| GET | `/api/admin/audit-logs?action=&from=` | action like `LOGIN_FAILED`, `from` is a date | 200, 400, 401, 403 | Admin |

Business rules: new accounts are always Students (a `role` in the body is ignored); approving a request turns
the Student into an Organiser; an admin cannot change or suspend their own account; suspended users cannot log in.

### S2a Event Management, organiser side – Adam (`eventhub-events-manage`)

| Method | Endpoint | Validates | Status codes | Roles |
|---|---|---|---|---|
| GET | `/api/events/mine` | valid token | 200, 401, 403 | Organiser, Admin |
| POST | `/api/events` | title 3–100, description 10–2000, venue 2–100, category exists, start in the future, end after start, capacity whole number 1–1000 | 201, 400, 401, 403, 415 | Organiser, Admin |
| PUT | `/api/events/{id}` | same as create; not cancelled; capacity not below `registeredCount` | 200, 400, 401, 403, 404, 409 | Owner, Admin |
| PATCH | `/api/events/{id}/status` | draft → published / cancelled, published → draft / cancelled, cancelled is final; cannot publish a past event; cannot go back to draft with registrations | 200, 400, 401, 403, 404, 409 | Owner, Admin |
| DELETE | `/api/events/{id}` | only if `registeredCount = 0` (checked inside DynamoDB) | 204, 401, 403, 404, 409 | Owner, Admin |

### S2b Event Catalogue – Mohamed (`eventhub-events-catalogue`)

| Method | Endpoint | Validates | Status codes | Roles |
|---|---|---|---|---|
| GET | `/api/events?q=&category=&date=&sort=&limit=` | `q` ≤ 100 chars; `category` matches `[A-Za-z0-9_-]{1,64}`; `date` is `YYYY-MM-DD`; `sort` is one of `date`/`title`/`seats`; `limit` is a whole number 1–50 | 200, 400 | Public |
| GET | `/api/events/{id}` | id matches `[A-Za-z0-9_-]{1,64}`; event must be `published` | 200, 400, 404 | Public |
| GET | `/api/categories` | – | 200 | Public |
| POST | `/api/events/{id}/poster` | body `{ dataBase64 }`; real PNG or JPEG (checked from the file's first bytes, not its name); ≤ 2 MB | 201, 400, 401, 403, 404, 415 | Owner, Admin |
| GET | `/api/events/{id}/poster` | event is published and has a poster | 200, 400, 404 | Public |

Business rules: only `published` events are visible here, and a `draft` answers **404**, exactly as an
unknown id does, so the catalogue cannot be used to discover unpublished events. Every filter is checked
against an allow-list and rejected with 400 if it does not match; the query is never "repaired". The
response is built field by field (`publicView()`), so an internal column added to the table later is
never exposed by accident. `seatsLeft` is computed as `capacity - registeredCount`. Posters live in a
bucket that blocks all public access; `GET .../poster` returns a **signed link that expires after
5 minutes**, which is the only way to see the image.

### S3 Registration & Ticketing – Mohamed (`eventhub-registrations`, `eventhub-email-sender`)

| Method | Endpoint | Validates | Status codes | Roles |
|---|---|---|---|---|
| POST | `/api/events/{id}/registrations` | event exists and is `published`; a seat is free; this student has no live ticket, all checked **inside one DynamoDB transaction** | 201, 400, 401, 403, 404, 409 (`EVENT_FULL`, `ALREADY_REGISTERED`), 429 | Student |
| GET | `/api/registrations/me` | valid token; the user id comes from the token | 200, 401, 403 | Student |
| DELETE | `/api/registrations/{id}` | the ticket must belong to the caller and still be active | 204, 400, 401, 403, 404, 409 | Owner (Student) |
| GET | `/api/events/{id}/registrations` | the event must belong to the caller (Admins: any) | 200, 400, 401, 403, 404 | Owner (Organiser), Admin |
| POST | `/api/checkin` | `ticketCode` matches `[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}`; the ticket's event must belong to the caller; a ticket works **once** | 200, 400, 401, 403, 404, 409 (`ALREADY_CHECKED_IN`), 415, 429 | Owner (Organiser), Admin |
| – | confirmation email | queued on SQS after a successful registration; never blocks the answer | – | – |

Business rules: the student id always comes from `req.user.id`, never from the URL or body. Cancelling
releases the seat in the same transaction that cancels the ticket, so the counter cannot drift. A cancelled
ticket may be replaced if a seat is still free, so a student who changes their mind can come back. Asking
for somebody else's ticket answers **404**, not 403: a 403 would confirm that the ticket exists.

Ticket codes are 10 characters from a 31-letter alphabet (`I`, `L`, `O`, `0` and `1` left out so a code read
off a phone screen is unambiguous), drawn with `crypto.randomInt`, formatted `ABCDE-12345`. That is about
8 × 10¹⁴ combinations and the codes are not sequential, so one ticket reveals nothing about any other.

### Data model

```
 users 1 ──── * organiser-requests        users 1 ──── * events (organiserId)
   │                                         │
   │ 1                                       │ 1
   *                                         *
 registrations * ──────────────────────── 1 events * ──── 1 categories
 (userId, eventId)                                │
                                                  └── posterKey → S3 eventhub-posters
 audit-logs: actorId → users (written by every service)
 login-attempts: id = "<ip>#<email>", deleted automatically (TTL)
```

| Table (DynamoDB) | Key / indexes | Main attributes | Written by | Read by | Operations |
|---|---|---|---|---|---|
| `eventhub-users` | `id`; `email-index` | name, email, passwordHash (bcrypt), role, status, createdAt | identity | identity | C, R, U, search (no delete: suspend instead) |
| `eventhub-organiser-requests` | `id`; `userId-index` | userId, clubName, reason, status, reviewedBy, reviewedAt | identity | identity | C, R, U (decide once) |
| `eventhub-audit-logs` | `id` | action, actorId, targetType, targetId, ip, details, createdAt | every Lambda | identity (admin) | C, R, filter (no update or delete) |
| `eventhub-login-attempts` | `id` = ip#email, TTL `expiresAt` | count, expiresAt | identity | identity | C/U (count), D on success |
| `eventhub-events` | `id`; `organiserId-index` | organiserId, title, description, categoryId, venue, startsAt, endsAt, capacity, registeredCount, status, posterKey | events-manage (seat counter: registrations, poster: catalogue) | all | C, R, U, D, query, search |
| `eventhub-categories` | `id` | name (6 seeded) | setup script | events-manage, catalogue | R |
| `eventhub-registrations` | `id`; `eventId-index`, `userId-index`, `ticketCode-index` | eventId, userId, ticketCode, status, checkedInAt | registrations | registrations, events-manage | C, R, U, query |

---

## 4. Role / permission matrix

Every check is done in the **backend**. Hiding a link in the website is only for convenience.
`requireAuth` (401) and `requireRole(...)` (403) are in `backend/shared/auth.js`; ownership is checked in each controller.

| Action | Not logged in | Student | Organiser | Admin | Where it is enforced |
|---|---|---|---|---|---|
| Sign up, log in | Yes | – | – | – | identity: `routes/auth.js` |
| View / edit own profile, change password | 401 | Yes | Yes | Yes | identity: `requireAuth`; id taken from the token, never the URL |
| Request organiser role | 401 | Yes (one pending) | 403 | 403 | identity: `requireRole('Student')` + 409 rule in `controllers/organiserRequests.js` |
| Approve / reject organiser requests | 401 | 403 | 403 | Yes | identity: `routes/admin.js` uses `requireRole('Admin')` for all `/api/admin/*` |
| Manage users (role, suspend) | 401 | 403 | 403 | Yes, not own account | identity: `requireRole('Admin')` + `CANNOT_CHANGE_SELF` check |
| Read audit log | 401 | 403 | 403 | Yes | identity: `requireRole('Admin')` |
| Create event | 401 | 403 | Yes | Yes | events-manage: `requireRole('Organiser','Admin')`; `organiserId` from the token |
| Edit / publish / cancel / delete event | 401 | 403 | **Own events only** (else 403) | Any event (logged as admin override) | events-manage: `loadOwnedEvent()` in `controllers/events.js` |
| My events | 401 | 403 | Own | Own | events-manage: query by `organiserId` from the token |
| Browse / search published events | Yes | Yes | Yes | Yes | catalogue: no token needed; drafts filtered out inside DynamoDB, so they never leave the database |
| Register, my tickets, cancel ticket | 401 | Own only | 403 | 403 | registrations: `requireRole('Student')`; the user id comes from the token, and `cancel()` re-checks ownership in the DynamoDB condition |
| Attendee list, check-in | 401 | 403 | Own events (else 404 / 403) | Any event | registrations: `requireRole('Organiser','Admin')` + `event.organiserId === req.user.id` in `controllers/registrations.js` |

---

## 5. External integration

**Built and deployed** as `backend/email-sender` (Lambda `eventhub-email-sender`), wired to the queue by
`infra/setup-email-trigger.sh`.

Design as implemented:
- **Service:** Resend email API (free tier, HTTPS REST).
- **Workflow:** when a student registers, the registrations Lambda puts an email job on the SQS queue
  `eventhub-email-queue`; the `eventhub-email-sender` Lambda reads the job and calls Resend to send the
  confirmation with the event details and ticket code. If sending fails 3 times the job moves to
  `eventhub-email-dlq` so it is not lost. Registration does not wait for the email.
- **Key storage:** the Resend API key is stored only in Secrets Manager as `eventhub/resend-api-key`
  (added with `aws secretsmanager put-secret-value`), never in the code, `.env` files or Git. Only the
  `email-sender` role can read it (`infra/iam/email-sender-policy.json`).

---

## 6. Deployment approach

**Choice: serverless on AWS (FaaS + managed services), deployed on Floci.**
The module requires deployment on Floci (or an equivalent AWS emulator) with at least 3 AWS services per student.

| Part | Service model |
|---|---|
| Website | S3 static website hosting (storage service, no server to manage) |
| API | API Gateway HTTP API + Lambda (Function as a Service) |
| Database | DynamoDB (managed NoSQL database, pay per request) |
| Secrets, queue, files, logs | Secrets Manager, SQS, S3, CloudWatch (managed services) |

**Why it suits the project:** no servers or operating systems to patch; each service is a separate Lambda so
each student owns their own function and IAM role; it scales automatically with the number of requests;
on real AWS a coursework-sized app stays in the free tier; and the whole setup is scripts, so it can be
rebuilt in minutes (`infra/setup-all.sh`). It also follows Lab 07 / Lab 08 (Express app wrapped
with `serverless-http`).

**Trade-offs:** the first request after a while is slow (cold start: 64 s the very first time on Floci while
the Node.js runtime downloads, then about 0.02 s); Lambda memory is not shared between requests, so state such
as the login rate limit must live in DynamoDB; DynamoDB has no joins, so data is shaped around the queries we
need (indexes such as `email-index`, `eventId-index`); and we have less control than with our own server.

**Deployed application URLs (Floci):**
- Website: `http://localhost:4566/eventhub-web/index.html`
- API: `http://<API_ID>.execute-api.localhost.floci.io:4566` (current API_ID `70a71e8aab`, printed by `source infra/api-vars.sh`)

**How to deploy from nothing** (Git Bash, project folder):

```bash
docker compose -f infra/floci/docker-compose.yml up -d
bash infra/setup-all.sh
bash infra/deploy-lambda.sh identity
bash infra/deploy-lambda.sh events-manage      # + Mohamed's Lambdas
bash infra/api-gateway.sh
bash infra/monitoring.sh
bash infra/deploy-frontend.sh
```

---

## 7. Threat model

| # | Threat | Category | Affected part | Implemented control | Evidence |
|---|---|---|---|---|---|
| T1 | Password guessing (brute force) on `POST /api/auth/login` | Identity | S1 login | bcrypt hashes; 5 failures per IP + email give 429 for 15 min (stored in DynamoDB with TTL); same message for wrong email and wrong password; `FailedLogins` metric + alarm | A13, Step 8 monitoring test |
| T2 | Forged, tampered or expired login token used to call the API | Identity | All protected routes | JWT signed with HS256 and a random 48-byte secret from Secrets Manager; signature and expiry checked on every request (`requireAuth`); 1-hour expiry | A9, A10, A11 |
| T3 | Privilege escalation: a Student calls admin or organiser routes, or sends `"role":"Admin"` | Identity / authorization | `/api/admin/*`, `/api/events` | `requireRole` in the backend; role only from the token; role in request bodies ignored; denied attempts written to the audit log and counted (`AccessDenied`) | A1, B1, B6, B12, C2, C26 |
| T4 | Insecure direct object reference: changing an id in the URL to edit or delete another organiser's event, or to read another user's profile | API / application | S2a events, S1 profile | `loadOwnedEvent()` checks `organiserId` = user id (403); profile id always from the token; attempts logged as `EVENT_ACCESS_DENIED` | C11, C12, C28 |
| T5 | NoSQL injection or malformed input through forms and query strings | Data / API | All endpoints | Validation of types, lengths, allowed values, dates and ranges in every controller; the DynamoDB SDK sends values as typed parameters (no queries built from text); body must be JSON (415), max 10 KB | A3, A4, A5, C4 to C8, B14, B20 |
| T6 | Stored cross-site scripting: a script inside an event title or a name shown to other users | API / application | Website pages | Every value from the API is shown with `textContent`, never `innerHTML`; Content-Security-Policy on every page allows only our own scripts and calls only to our API | `frontend/README.md` rules, all pages |
| T7 | Secrets leaked through the repository or the frontend | Cloud configuration | Repository, website | JWT secret generated randomly inside Secrets Manager; `.env` git-ignored; only `.env.example` with empty values committed; diff checked before every commit; nothing secret in `frontend/` | A16, secret check before every commit |
| T8 | Over-privileged Lambda: a bug or compromise in one function gives access to all data | Cloud configuration | IAM | One role per Lambda with only its own tables, actions, secret and log group (the catalogue can read but not write events; the email sender cannot read any table) | `infra/iam/*.json`, `bash infra/check.sh` |
| T9 | Sensitive data leaked in logs or error messages (password hashes, tokens, stack traces) | Data | All Lambdas, CloudWatch | `publicUser()` never returns `passwordHash`; the central error handler returns a generic 500 message; request logs contain only method, path, status, time and user id | A16, B13 |
| T10 | Lost registrations or double decisions when two requests arrive at the same time | API / application | events-manage, identity, registrations | Delete only if `registeredCount = 0`, organiser requests decided only if still `pending`, both checked inside DynamoDB; capacity cannot go below registrations; registering writes the ticket and increments `registeredCount` in a single `TransactWriteItems`, with `registeredCount < capacity` as a condition, so the event cannot be overbooked even if two students click Register in the same millisecond | C19, B10 |
| T11 | Misconfigured CORS lets any website call the API from a user's browser | Cloud configuration | API | `CORS_ORIGINS` allow-list with only our website origin | A15 |

---

## 8. Security controls

| Control | How it is implemented | Where |
|---|---|---|
| Authentication | Sign up and login with bcrypt (cost 10); JWT (HS256, 1 hour) sent as `Authorization: Bearer`; `requireAuth` on every protected route | `backend/identity`, `backend/shared/auth.js` |
| Authorization | Roles Student / Organiser / Admin from the token; `requireRole` in the backend; all admin routes locked in one place (`routes/admin.js`) | `backend/shared/auth.js` |
| Ownership checks | Events changed only by their owner or an Admin; profile and organiser requests always use the id from the token | `events-manage/controllers/events.js`, `identity/controllers/users.js` |
| Input validation | Every field checked for type, length, format, range and allowed values; JSON only (415); bodies max 10 KB; the browser repeats the checks only for friendly messages | controllers, `shared/http.js` |
| Least privilege | One IAM role per Lambda; each policy lists exact actions and resources (tables, indexes, queue, secret, own log group). Example: identity may `DeleteItem` only on `login-attempts` | `infra/iam/*-policy.json` |
| Secrets handling | JWT secret created randomly in Secrets Manager by the setup script and read at runtime (kept in memory); Resend key also in Secrets Manager; no secret in the code, `.env.example`, the frontend or the Git history | `shared/secrets.js`, `infra/setup-all.sh` |
| Logging | JSON request lines with the status code; audit entries for security actions in the table and the logs; no passwords, tokens or bodies | `shared/http.js`, `shared/audit.js` |
| Monitoring | CloudWatch metric filters `FailedLogins`, `BlockedLogins`, `AccessDenied`, `ServerErrors`; alarm on 5 or more failed logins in 5 minutes | `infra/monitoring.sh` |
| Secure transport | On real AWS, API Gateway and the AWS SDK use HTTPS/TLS. On Floci everything runs on `localhost` over HTTP and never leaves the PC (see limitations) | – |
| Encryption at rest | On real AWS, DynamoDB, S3, SQS and Secrets Manager encrypt data at rest by default; passwords are also hashed with bcrypt | – |
| Browser protection | Content-Security-Policy on every page; `textContent` only; token in `sessionStorage` (removed when the tab closes) | `frontend/*.html`, `frontend/js/api.js` |

**Shared responsibility**

| AWS (the provider) is responsible for | We (the team) are responsible for |
|---|---|
| Physical data centres, servers, network and hardware | Our application code: validation, authentication, authorization and ownership checks |
| Patching the operating system and Node.js runtime of Lambda, and the DynamoDB engine | IAM: writing a least-privilege policy for each Lambda and choosing who can access the account |
| Availability and automatic scaling of Lambda, API Gateway, DynamoDB, S3 and SQS | Secrets: keeping them in Secrets Manager, never committing them, rotating them if leaked |
| Encryption at rest of the managed services and TLS on AWS endpoints | Configuration: CORS, public access block on the posters bucket, which routes API Gateway allows |
| Isolation between customers and protection against large-scale attacks (DDoS) | Our data, logging and monitoring, backups/recovery and testing our own application |

**Why broad administrative access is inappropriate.** If every Lambda used one admin role, a single bug or
stolen credential in any function (for example the email sender, which talks to an outside service) would
let an attacker read every password hash, delete all events and read all secrets. With one small role per
Lambda the damage stays inside that function's own resources. The same goes for people: only Adam and Mohamed
have access to the repository, and admin accounts in the app are only created with `create-admin.sh`, never
through sign up.

---

# Implementation evidence

## 9. GitHub repository

https://github.com/aboziedd/eventhub *(made public before submission)*

- `backend/<lambda>/` one folder per Lambda (`routes/` → `controllers/` → `services/`, `app.js`, `lambda.js`, `server.js`), `backend/shared/` code used by every Lambda
- `frontend/` the website, `infra/` every AWS resource as scripts and IAM policy files, `tests/` REST Client files, `docs/` plan, API contract, deployment and test records, this report
- Every step was built on its own branch and merged with a pull request (#1 to #10), and Mohamed's S2b and S3 work was reviewed and merged the same way, so each member's commits are traceable.
- No credentials: `.env` files are git-ignored, the JWT secret only exists in Secrets Manager, test passwords stay in a git-ignored local file. Every commit was checked for secrets before it was made.

## 10. Demo video

https://drive.google.com/file/d/14dCeBBneKF96u3ybaBmHEV6EAJAbR4q9/view?usp=sharing (4 min 26 s, captions,
no sound; recorded on the deployed Floci stack with all five Lambdas, 28/11/2026)

Order: end-to-end scenario first (sign up → organiser request → admin approves → organiser creates and
publishes an event → student finds it and registers → check-in, a wrong-format code and a used ticket refused →
delete refused because of the registration), then security scenarios (a Student opening the Admin page gets
403, password guessing blocked with 429 after 5 failures) and the CloudWatch alarm turning to ALARM.

## 11. Log and monitoring evidence

![Alarm in ALARM state](screenshots/01-alarm.png)
*Figure 1: Floci console, CloudWatch: alarm `eventhub-failed-logins-high` in state ALARM after the controlled attack.*

![LOGIN_FAILED lines in CloudWatch Logs](screenshots/02-logs.png)
*Figure 2: CloudWatch Logs, `/aws/lambda/eventhub-identity`, filtered on `LOGIN_FAILED`: five failures for the same
account from the same IP within one second. The email and IP are logged, the password is not.*

![Audit log on the admin page](screenshots/03-admin-audit-log.png)
*Figure 3: the admin page audit log filtered to `LOGIN_FAILED`: five failures in a row on one account, after which
the rate limit locked it.*

**What is logged.** Each request: `{"type":"request","method":"GET","path":"/api/admin/users","status":403,"ms":4,"userId":"..."}`.
Each security event: `{"type":"audit","action":"LOGIN_FAILED","actorId":...,"ip":"127.0.0.1","details":{"email":"..."}}`
(also stored in the `eventhub-audit-logs` table and shown on the admin page). Passwords, tokens, request bodies
and query strings are never logged.

**Metrics and alarm.** Metric filters count matching log lines into the `EventHub` namespace:
`FailedLogins`, `BlockedLogins`, `AccessDenied`, `ServerErrors`. Alarm `eventhub-failed-logins-high` fires at
5 or more failed logins in 5 minutes.

**Example that reveals suspicious activity.** Controlled test on our own app: 6 wrong passwords on one account
and a Student calling 3 admin/organiser routes. Output of `bash infra/monitoring-report.sh`:

```
== Metrics, last hour (namespace EventHub)
  FailedLogins   5.0
  BlockedLogins  2.0
  AccessDenied   3.0
  ServerErrors   0
== Alarm
eventhub-failed-logins-high	ALARM	Threshold Crossed: 1 datapoint(s) breaching the threshold.
== Log query: failed logins in the last hour, per account and IP (no passwords are logged)
      5 victim29048@bue.edu.eg from 127.0.0.1
      5 rl.test8288@bue.edu.eg from 127.0.0.1
      5 adam.test8137@bue.edu.eg from 127.0.0.1
```

**Interpretation.** Several accounts with exactly 5 failures from the same IP is the pattern of a
password-guessing script that our rate limit stopped (after 5 failures the account is locked, which is why
`BlockedLogins` went up). The alarm changed from OK to ALARM about 2 minutes after the attack. `AccessDenied` = 3
matches the 3 forbidden calls, and the request lines show the same `userId` on all three, so one Student was
probing admin pages. `ServerErrors` = 0 means no request crashed.

## 12. Security test table

Controlled tests against our own deployed API (full lists: `docs/deployment.md`, Steps 4, 6, 7 and 8).

| ID | Category | Scenario | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| S1 | Unauthenticated access | `GET /api/users/me` with no token | 401 `UNAUTHENTICATED` | 401 | Pass | A9 |
| S2 | Unauthenticated access | `POST /api/events` with no token | 401 | 401 | Pass | C3 |
| S3 | Token tampering | Token with one character changed / token signed with a guessed secret claiming `Admin` | 401 both | 401 both | Pass | A10, A11 |
| S4 | Unauthorized role | Student calls `GET /api/admin/users` | 403 `FORBIDDEN` | 403 | Pass | B6 |
| S5 | Unauthorized role | Student calls `POST /api/events` | 403 | 403 | Pass | C2 |
| S6 | Privilege escalation | Sign up and edit profile with `"role":"Admin"` in the body | still Student | Student | Pass | A1, B1 |
| S7 | Ownership / access check | Organiser B edits and deletes organiser A's event | 403 both, logged | 403, `EVENT_ACCESS_DENIED` in audit log | Pass | C11, C12, C28 |
| S8 | Ownership / access check | Admin tries to change own role | 403 `CANNOT_CHANGE_SELF` | 403 | Pass | B15 |
| S9 | Invalid input | Event with end before start / capacity 0 / capacity as text / unknown category | 400 each | 400 each | Pass | C4, C6, C7, C8 |
| S10 | Invalid input | Malformed JSON / body not JSON | 400 / 415 | 400 / 415 | Pass | A4, A5 |
| S11 | Brute force | 5 wrong passwords then the correct one | 429 `TOO_MANY_ATTEMPTS` | 429 | Pass | A13 |
| S12 | Secret exposure review | Search CloudWatch logs for the test password and token; check every commit for keys | 0 matches; no secrets in Git | 0 and 0; none | Pass | A16 |
| S13 | Data exposure | Admin user search must not return password hashes | no `passwordHash` field | none | Pass | B13 |
| S14 | Suspended account | Suspended user logs in with the correct password | 403 `ACCOUNT_SUSPENDED` | 403 | Pass | B17 |
| S15 | CORS | Preflight from our website / from `http://evil.example` | allowed / no allow header | as expected | Pass | A15 |
| S16 | Route not exposed | `DELETE /api/users/me` (not declared in API Gateway) | 404 from API Gateway | `{"message":"Not Found"}` | Pass | A14 |
| S17 | Secret exposure review | Log in with `someone@bue.edu.eg / MySecretPass1` typed into the email box | the log stores `(not an email)`, the text is never logged | `"email":"(not an email)"`, 0 log matches for `MySecretPass1` | Pass (after fix) | `docs/deployment.md` |
| S18 | Information leak | Response headers of the API | no `X-Powered-By: Express` | header removed | Pass (after fix) | `curl -i` |

![Unauthenticated request refused](screenshots/07-unauthenticated-401.png)
*Figure 4 (S1): `GET http://70a71e8aab.execute-api.localhost.floci.io:4566/api/users/me` opened with no login:
the API answers 401 with `UNAUTHENTICATED`.*

![Event form validation](screenshots/06-event-form-validation.png)
*Figure 5 (S9): the event form with an end time before the start time is refused with a clear message
(the API refuses the same request with 400).*

### S2b and S3 (Mohamed)

Written as `tests/mohamed.http` (45 cases, M1–M45) and run against the deployed API on Floci with
`bash tests/run-mohamed-tests.sh`, which builds its own fixtures and prints this table
(raw output: `docs/test-results-mohamed.md`). **45 of 45 passed.**

| ID | Category | Scenario | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| S19 | Information leak | Public `GET /api/events/{id}` for a **draft** event | 404 `EVENT_NOT_FOUND`, byte-identical to an unknown id | 404 `EVENT_NOT_FOUND`, identical to M8 | Pass | M9, M8 |
| S20 | Invalid input | `?sort=title;DROP TABLE`: a value not on the allow-list | 400 `VALIDATION_ERROR` | 400 `VALIDATION_ERROR` | Pass | M10 |
| S21 | Invalid input | `?category=../../etc/passwd` | 400 `VALIDATION_ERROR` | 400 `VALIDATION_ERROR` | Pass | M11 |
| S22 | Invalid input | `?date=10-03-2027` (wrong format), `?limit=9999` (out of range) | 400 each | 400 both | Pass | M12, M13 |
| S23 | Unauthenticated access | `POST /api/events/{id}/registrations` with no token | 401 `UNAUTHENTICATED` | 401 `UNAUTHENTICATED` | Pass | M14 |
| S24 | Token tampering | Register with a token whose payload claims `"role":"Admin"` but is unsigned | 401 `UNAUTHENTICATED` | 401 `UNAUTHENTICATED` | Pass | M15 |
| S25 | Unauthorized role | An **Organiser** tries to register for an event | 403 `FORBIDDEN` | 403 `FORBIDDEN` | Pass | M16 |
| S26 | Race / duplicate | The same student registers twice for one event | 409 `ALREADY_REGISTERED`; `registeredCount` rises by exactly 1 | 409 `ALREADY_REGISTERED`; count = 1 | Pass | M18, M19 |
| S27 | Race / capacity | Students race for the last seat on a `capacity: 1` event, sequentially and then **four at the same instant** | exactly one 201, the rest 409 `EVENT_FULL`; `registeredCount` never exceeds `capacity` | 201 then 409 `EVENT_FULL`. Concurrent run: **1 x 201, 3 x 409, registeredCount = 1, seatsLeft = 0** | Pass | M20, M21, `tests/race-demo.sh` |
| S28 | Ownership / access check | Student B deletes student A's ticket | 404 `REGISTRATION_NOT_FOUND` (**not** 403, because a 403 would confirm the ticket exists); A's ticket still active | 404 `REGISTRATION_NOT_FOUND`; ticket still `registered` | Pass | M24, M25 |
| S29 | Unauthorized role | A Student calls the check-in endpoint | 403 `FORBIDDEN` | 403 `FORBIDDEN` | Pass | M26 |
| S30 | Invalid input | Check-in with `"not-a-code"`, then with a well-formed but unknown code | 400 `VALIDATION_ERROR`, then 404 `TICKET_NOT_FOUND` | 400, then 404 `TICKET_NOT_FOUND` | Pass | M27, M28 |
| S31 | Replay | The same ticket code is scanned twice | first 200, second 409 `ALREADY_CHECKED_IN` | 200 then 409 `ALREADY_CHECKED_IN` | Pass | M29, M30 |
| S32 | Data exposure | A Student requests the attendee list of an event | 403 `FORBIDDEN` (otherwise anyone could harvest who attends what) | 403 `FORBIDDEN` | Pass | M32 |
| S33 | Malicious upload | Poster upload whose bytes are `<script>alert(1)</script>` | 400 `VALIDATION_ERROR`: the type is read from the file's first bytes, so a `.png` name does not help | 400 `VALIDATION_ERROR` | Pass | M38 |
| S34 | Ownership / access check | A Student uploads a poster to somebody's event | 403 `FORBIDDEN` | 403 `FORBIDDEN` | Pass | M40 |
| S35 | Data exposure | The posters bucket is reached directly without a signed link | refused: `BlockPublicAcls`/`RestrictPublicBuckets` are on and the only access is a 5-minute signed URL | 200 with `expiresIn: 300`; the bucket itself blocks public access | Pass | M41 |
| S36 | Invalid input | `POST /api/checkin` with `Content-Type: text/plain`, then with broken JSON | 415, then 400 | 415, then 400 | Pass | M42, M43 |

**On S27.** Running two registrations one after the other only shows that the second one is refused, which a
naive "read the count, then write" implementation would also pass. `tests/race-demo.sh` therefore starts four
registrations in the background and waits on them together, so they reach DynamoDB at the same moment. The
result was one `201` and three `409 EVENT_FULL`, with `registeredCount` finishing at exactly 1: the seat
cannot be sold twice because the capacity check is a `ConditionExpression` inside the same transaction that
writes the ticket, not a separate read.

## 13. Integrated testing

All five Lambdas were deployed together on one Floci stack (Adam's PC, 28/11/2026) from the merged `main`
branch, behind one API Gateway (`70a71e8aab`), and tested as one system.

Main end-to-end workflow: sign up (S1) → request organiser role (S1) → admin approves (S1) → organiser
creates and publishes an event (S2a) → student sees it in the catalogue (S2b) → student registers (S3) →
confirmation email job (S3 → SQS → email-sender) → organiser sees the attendee list and checks the student
in (S3) → organiser tries to delete the event (S2a, refused because of the registration).

| ID | Step (services involved) | Expected | Actual | Result |
|---|---|---|---|---|
| I1 | Sign up, organiser request, admin approval, log in again as Organiser (S1) | role becomes Organiser | as expected (W8 to W15) | Pass |
| I2 | Organiser creates and publishes events (S2a) | 201, then 200 | 201, 200 | Pass |
| I3 | Published events appear on the home page (S2a → S2b) | listed, with seats left | listed in the browser | Pass |
| I4 | All 45 S2b and S3 API cases run against the shared API (S1 tokens, S2a events) | 45 pass | 45 pass, 0 fail | Pass |
| I5 | Registration puts an email job on the queue, email-sender looks up the address in `eventhub-users` (S3 → SQS → email-sender) | message consumed, recipient found | `recipientResolved: true`; not sent because no Resend key is set; queue and DLQ both 0 | Pass |
| I6 | Organiser deletes an event that has a registration (S2a + S3) | 409 | 409 | Pass |
| I7 | Organiser cancels the event, then it is opened in the catalogue (S2a → S2b) | 404 | 404 | Pass |
| I8 | Student registers for the cancelled event (S2a → S3) | 404 | 404 | Pass |
| I9 | Metric filters exist on all five log groups (monitoring) | 5 log groups | 5 log groups | Pass |

I6 replaces the earlier test that simulated `registeredCount = 5`: the seat counter was set by real
registrations through the registrations Lambda.

## 14. Cost and resource statement

| Resource | Amount | Cost on real AWS for this coursework |
|---|---|---|
| Lambda | 5 functions, 128 MB default, 10 s timeout | Free tier (1M requests/month) |
| API Gateway HTTP API | 1 API | Free tier (1M calls/month for 12 months) |
| DynamoDB | 7 tables, on-demand (pay per request), a few hundred items | Free tier (25 GB) |
| S3 | 2 buckets, a few small files | Free tier |
| SQS | 2 queues | Free tier (1M requests/month) |
| Secrets Manager | 2 secrets | About $0.40 per secret per month (the only paid item, about $0.80/month) |
| CloudWatch | log groups, 4 metric filters, 1 alarm | Free tier (5 GB logs, 10 alarms) |

On Floci everything runs on our own PC and costs nothing.

**How we avoid unnecessary cost:** no servers running all day (Lambda only runs when called); DynamoDB
on-demand, so nothing is paid when idle; no NAT gateway, load balancer or EC2; small Lambdas with short
timeouts; the JWT secret is read once and kept in memory, so Secrets Manager is not called on every request;
test data is small.

**More load at coursework scale:** Lambda starts more copies automatically when more requests arrive, and
API Gateway and DynamoDB on-demand scale on their own, so a busy event launch does not need any change.
The login rate limit and the 10 KB body limit stop one client from using a lot of resources. Email sending is
moved to a queue, so a slow email service does not slow down registration.

## 15. Recovery approach

- **Configuration:** every AWS resource is created by scripts in `infra/` that are safe to run again. After
  accidental deletion or a misconfiguration: `bash infra/reset-all.sh --yes` (optional, to start clean) then
  `setup-all.sh`, `deploy-lambda.sh` for each Lambda, `api-gateway.sh`, `monitoring.sh`, `deploy-frontend.sh`.
  This was tested: everything was deleted and rebuilt from the repository, and `/api/health` answered 200 again
  (`docs/deployment.md`, recovery test).
- **IAM policies** live in Git (`infra/iam/`); a wrong change in Floci is undone with `update-policies.sh`.
- **Data:** Floci keeps tables after a restart (`FLOCI_STORAGE_MODE: persistent`). The rebuild restores the
  structure but not the data. On real AWS we would turn on DynamoDB point-in-time recovery and S3 versioning.
- **Compromise:** if the JWT secret leaks, put a new random value in Secrets Manager: all old tokens stop
  working at once and users log in again. If an admin account is compromised, another admin suspends it.
  The audit log shows what the account did.

## 16. Limitations

| Limitation | Why | Improvement |
|---|---|---|
| Role change or suspension only fully applies when the 1-hour token expires (or at next login) | The role is inside the token, to avoid a database read on every request | Check the user's status in the database in `requireAuth`, or use shorter tokens with refresh tokens |
| No HTTPS on Floci | Floci runs on `localhost` over HTTP | On real AWS, API Gateway and CloudFront give HTTPS; add HSTS |
| Alarm has no notification | No email service for alarms on Floci | Send the alarm to an SNS topic with the admins' emails |
| Login rate limit is per IP + email | Simple and stops guessing on one account | Also limit per IP across all accounts, and add CAPTCHA after several failures |
| Admin user search and audit log use a table scan | Fine for a university-sized table | Add indexes or paginate results when the tables grow |
| No data backups on Floci | Floci has no point-in-time recovery | DynamoDB point-in-time recovery and S3 versioning on real AWS |
| Token kept in `sessionStorage` | Simple for a static website | httpOnly secure cookies to protect the token from scripts |
| No load test results | Not required, time spent on security | Run a Grafana k6 test as in Lab 08 |
| CloudWatch logs have no retention period | Default keeps logs forever | Set a 14 or 30 day retention to limit storage cost |

---

# Individual contribution statements

## Adam Abozied (231330)

**Owned components:** S1 Identity & Administration (`backend/identity`, Lambda `eventhub-identity`) and
S2a Event Management, organiser side (`backend/events-manage`, Lambda `eventhub-events-manage`), plus the
shared code every Lambda uses (`backend/shared`).

**Functions implemented:**
- S1: sign up, log in with a rate limit, log out, view and edit my profile, change password, request the
  organiser role, admin approves or rejects requests, admin searches users and changes role or suspends,
  admin reads and filters the audit log.
- S2a: create an event (draft), edit or reschedule, publish / unpublish / cancel (status workflow), delete
  (only without registrations), my events.

**Frontend:** shared layout, navigation that changes with the role, `js/api.js` (`apiRequest()` adds the token
and handles expired sessions), sign up, login, profile (edit name, change password, organiser request), admin
page (requests, users, audit log), my events, create/edit event form, Content-Security-Policy on every page.

**Backend / API:** Express routes → controllers → services in both Lambdas, wrapped with `serverless-http`
like Lab 07; 17 endpoints with validation and the status codes in section 3.

**Data operations:** DynamoDB with the AWS SDK: query by index (`email-index`, `userId-index`,
`organiserId-index`), conditional updates (decide a request only once, delete an event only if
`registeredCount = 0`), atomic counter for failed logins with TTL expiry, scans with filters for the admin pages.

**Security controls:** bcrypt passwords; JWT signed with a secret from Secrets Manager; `requireAuth` and
`requireRole` used by every Lambda; ownership check on events; input validation; login rate limit; audit
logging; no password hashes in answers; the IAM policies for my two Lambdas; `create-admin.sh` so admin
accounts are never created through sign up.

**Infrastructure and monitoring (shared, my part):** `setup-all.sh`, `deploy-lambda.sh`, `api-gateway.sh`,
`deploy-frontend.sh`, `update-policies.sh`, the CloudWatch metric filters and alarm (`monitoring.sh`,
`monitoring-report.sh`).

**Tests:** `tests/adam.http`; 17 tests for login (A1 to A17), 20 for profile/organiser/admin (B1 to B20),
28 for events (C1 to C28), browser tests W1 to W15, the recovery test and the monitoring test. Results in
`docs/deployment.md`.

**Integration:** the shared auth code is used by every Lambda, `docs/api-contract.md` defines the token,
error format and table ownership for both of us, and my S2a writes the events that Mohamed's catalogue and
registrations read.

**Important technical decisions:**
- One Lambda per service with its own IAM role, so ownership and least privilege are clear.
- S2 split into two Lambdas (manage / catalogue) so Mohamed's role can only read events.
- Rate-limit counter in DynamoDB with TTL, because Lambda memory is not shared between requests.
- Delete and decision rules checked inside DynamoDB (conditions), so two requests at the same time cannot break them.
- The JWT secret is created randomly inside Secrets Manager, so nobody ever sees it.

**Difficulties and how they were solved:**
- On Lambda every POST failed with "Name is required", although it worked on my PC. `serverless-http` puts the
  body on `req.body` as raw bytes and Express 5 then skips JSON parsing. Fixed with `parseLambdaBody` in
  `shared/http.js` and re-tested on the deployed API.
- The rate-limit test seemed to fail on Lambda; checking the DynamoDB table showed my test had a successful
  login in the middle, which correctly reset the counter. The code was right, the test was wrong.
- A form did not hide while a request was pending: the CSS `form { display: grid }` overrode the `hidden`
  attribute. Fixed with a `[hidden]` rule.
- The request log showed `/audit-logs` instead of `/api/admin/audit-logs` (inside a router `req.path` is
  relative). Fixed by using `req.originalUrl`.
- Changing an IAM policy file did not change Floci, because the setup script only creates policies. Added
  `update-policies.sh`.
- While testing, the email and password were pasted together into the email box, and the failed-login audit
  entry stored that text, so a password could end up in the logs. Fixed: the log now only stores the email
  if it really looks like an email, otherwise `(not an email)` (test S17).
- A `curl -i` test showed the header `X-Powered-By: Express`, which tells attackers our framework. Removed
  with `app.disable('x-powered-by')` in both Lambdas (test S18).

**Repository evidence:** pull requests #1 to #8 on https://github.com/aboziedd/eventhub/pulls?q=is%3Apr+is%3Aclosed
(commits prefixed `S1:`, `S2a:`, `Frontend:`, `Monitoring:`).

![Admin page, users](screenshots/04-admin-users.png)
*Figure 6: admin page: every user with role and status, a suspended user with Reactivate, and the admin's own
row without buttons (an admin cannot change their own account).*

![My events](screenshots/05-my-events.png)
*Figure 7: an approved organiser's "My events" page with the actions allowed for a published event.*

Also see Figures 1 to 5 (alarm, logs, audit log, unauthenticated request, form validation).

## Mohamed (245657)

**Owned components:** S2b Event Catalogue (`backend/events-catalogue`, Lambda `eventhub-events-catalogue`),
S3 Registration & Ticketing (`backend/registrations`, Lambda `eventhub-registrations`) and the asynchronous
email pipeline (`backend/email-sender`, Lambda `eventhub-email-sender` behind SQS). On the shared
infrastructure I added the API Gateway routes for both of my Lambdas, the script that connects the SQS queue
to the email Lambda (`setup-email-trigger.sh`), and the changes to the registrations and email-sender IAM policies (seat counter and recipient lookup).

**Functions implemented:**
- S2b: browse and search published events (keyword, category, date, sort, limit), event detail with seats
  left, the category list, poster upload to S3 and a signed link to display it.
- S3: a student registers for an event (capacity check and duplicate check in one transaction), views their
  own tickets, cancels a ticket and releases the seat; an organiser views the attendee list of their own
  event and checks attendees in by ticket code; a confirmation email is queued on registration.

**Frontend:** the public catalogue on the home page (`js/index.js`: search bar, category filter, date filter,
sort, result cards), the event detail page with the Register button (`event.html`, `js/event.js`), the
student's tickets page with Cancel (`my-tickets.html`, `js/my-tickets.js`), and the organiser's check-in desk
with the attendee list (`checkin.html`, `js/checkin.js`). Every value coming back from the API is written
with `textContent`, never `innerHTML`, so an event title typed by an organiser can never run as script.

**Backend / API:** two separate Express apps, each with its own `app.js` / `lambda.js` / `server.js`,
routes → controllers → services, wrapped with `serverless-http` and following Adam's `backend/identity`
reference layout and `backend/shared` middleware; 11 endpoints with the validation and status codes in
section 3, plus the SQS-triggered handler, which is a plain Lambda rather than an Express app.

**Data operations:** DynamoDB with the AWS SDK. The core of my part is one `TransactWriteItems` that writes
the ticket and increments the seat counter together, with a `ConditionExpression` on each half
(`attribute_not_exists(id) OR status = 'cancelled'`, and `registeredCount < capacity AND status =
'published'`), reading `error.CancellationReasons` to tell `ALREADY_REGISTERED` from `EVENT_FULL`. Because
the registrations table is keyed on `id`, I derive that id deterministically from the event id and the user
id the way a UUIDv5 is built, so a duplicate registration **collides with its own first row** and is refused
by the database rather than by a read-then-write check in Node. Also: queries on three indexes
(`eventId-index`, `userId-index`, `ticketCode-index`), a conditional update so a ticket can be checked in
exactly once, filtered scans for the catalogue, and `PutObject`/signed `GetObject` on S3 for posters.

**Security controls:** every route uses Adam's `requireAuth`/`requireRole`; ownership is re-checked inside
the DynamoDB condition, not only in Node; 404 instead of 403 wherever a 403 would confirm that a record
exists; allow-list validation on every query parameter; unguessable, non-sequential ticket codes; a ticket
that works exactly once; uploads validated by magic bytes rather than by file name or `Content-Type`, with
the S3 key built from the event id so `../` in a file name cannot escape; a private posters bucket reached
only by 5-minute signed links; security headers (CSP, `nosniff`, `X-Frame-Options`, `no-store`) on the API;
and an audit entry for every refusal as well as every success.

**Tests:** `tests/mohamed.http`, 45 cases (M1–M45), of which 12 are security tests: rows S19 to S36 in
section 12.

**Integration:** my two Lambdas read the `events` table that Adam's S2a writes, and `registeredCount` is the
one field I write back to it, which is the project's clearest least-privilege example: my IAM policy allows
`UpdateItem` on `eventhub-events` only for the attributes `id` and `registeredCount`
(`infra/iam/registrations-policy.json`), and the catalogue role may touch only `posterKey`. My registrations
Lambda is also the producer for the email pipeline that the `email-sender` Lambda consumes.

**Decisions:**
- Registering is a **transaction, not a check followed by a write.** A read-then-write would let two students
  both pass the capacity check before either writes. Pushing both conditions into DynamoDB makes
  overbooking impossible rather than unlikely.
- **404 over 403** for other people's tickets and for draft events. Returning 403 is a small information
  leak: it confirms the record exists.
- **Queue the email, do not send it.** A slow or failing email provider must never make a registration fail.
  Three failures send the job to the dead-letter queue instead of looping.
- **Poster type checked by bytes, not by name.** A file called `poster.png` is not a PNG.
- My rate limiter is **per Lambda container and I say so** in the code: a shared counter would need its own
  DynamoDB table, and my role deliberately is not granted one. The real protections against the attacks it
  would mitigate are the DynamoDB conditions and the size of the ticket-code space, not the limiter.

**Difficulties:**
- Getting Floci running at all took most of a day: WSL2 reported that virtualisation was disabled while the
  BIOS reported it enabled. The cause was `hypervisorlaunchtype` set to `off`, on top of a corrupted Windows
  component store (a `pending.xml` that survived reboots) that had to be repaired with
  `DISM /Online /Cleanup-Image /RestoreHealth` before the Hyper-V services existed at all.
- On Lambda, `serverless-http` hands Express the body as a `Buffer`, so `express.json()` skips it and every
  `POST` with a body failed validation. The project's `shared/http.js` `parseLambdaBody` fixes this; I hit
  the same problem independently while testing an earlier build and traced it with a temporary echo route.
- `capacity` and `status` are reserved words in DynamoDB, so both have to be aliased
  (`#cap`, `#st`) inside the condition expression.
- Floci stores IAM policies but does not enforce them, so a denied call cannot be demonstrated live against
  the emulator. The least-privilege design is therefore evidenced by the policy documents and by reasoning
  about them, not by a screenshot of an `AccessDeniedException`.

**Repository evidence:** branch `feature/mohamed-registrations-catalogue`, merged into `main` by pull
request. My files: `backend/registrations/`, `backend/events-catalogue/`, `backend/email-sender/`,
`frontend/{event,my-tickets,checkin}.html`, `frontend/js/{index,event,my-tickets,checkin}.js`,
`infra/setup-email-trigger.sh`, my route blocks in `infra/api-gateway.sh`, and `tests/mohamed.http`.
