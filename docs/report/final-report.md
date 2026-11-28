# EventHub – University Events Platform

Cloud Computing and Cloud Security (26CSCN29H), Final Phase report
Group 45: Adam Abozied (231330), Mohamed Salim (245657)
Repository: https://github.com/aboziedd/eventhub

> Malak Hani (240684) did not take part in the Final Phase. Her part (S2 Event Management) was split between
> Adam (organiser side) and Mohamed (public catalogue). The lecturer was told by email.

---

## 1. Problem definition

BUE clubs post their events on WhatsApp groups and Instagram stories, so many students miss them. Organisers
cannot limit seats, check people in at the door or see who registered, and nobody can see who changed or
cancelled an event.

EventHub puts all events in one website. Students find an event and book a seat, organisers manage their own
events and check people in with a ticket code, and admins approve organisers and read a security log. Events
cannot be overbooked, because the backend enforces the capacity.

| Role | Who | What they can do |
|---|---|---|
| Student | Any BUE student (every new account) | Browse and search events, register, see and cancel tickets, ask to become an organiser |
| Organiser | Club member approved by an admin | Create, edit, publish, cancel and delete their own events, see attendees, check people in |
| Admin | Student Affairs staff | Approve organisers, manage users (role, suspend), read the audit log, manage any event |

| In scope | Out of scope (why) |
|---|---|
| Accounts, login, three roles | Payments (events are free, and payments add risk) |
| Create, edit, publish, cancel, delete and search events | Mobile app (the website works on phones) |
| Registration with a seat limit, tickets, cancelling, check-in | Seat maps (university events use open seating) |
| Confirmation email through an external API | Login with the BUE student system (no access to it) |
| Audit log, CloudWatch monitoring, deployment on Floci | More than one university |

## 2. Architecture diagram

![EventHub architecture](screenshots/00-architecture.png)
*Architecture of EventHub on Floci (local AWS, us-east-1). The numbers follow one request from the browser to the email.*

The browser loads the website from S3 (1) and calls the API with its login token (2). API Gateway sends each
route to the Lambda that owns it (3). The Lambdas use DynamoDB, S3 and Secrets Manager through the AWS SDK (4),
each with its own IAM role. When a student registers, the registrations Lambda puts an email job on an SQS
queue (5), and the email Lambda sends it through the Resend API (6).

| Layer | Service | Talks to |
|---|---|---|
| Presentation | S3 static website (`eventhub-web`) | API Gateway, with `fetch()`, JSON and the token in the `Authorization` header |
| API and logic | API Gateway HTTP API + 5 Lambdas (Node.js, Express with `serverless-http`) | DynamoDB, S3, SQS and Secrets Manager through the AWS SDK |
| Data | DynamoDB (7 tables), S3 posters bucket | Only the Lambdas; the browser never reaches the database |
| Async and external | SQS queue + email Lambda → Resend API | Registration does not wait for the email |
| Security and operations | Secrets Manager, IAM, CloudWatch | Used by every Lambda |

## 3. Service and API list, data model

Every error has the same shape: `{ "error": { "code": "...", "message": "..." } }`. A route that is not
declared in API Gateway gets `{"message":"Not Found"}` and never reaches a Lambda.

### S1 Identity and Administration (Adam, `eventhub-identity`)

| Endpoint | Validates | Status codes | Roles |
|---|---|---|---|
| `POST /api/auth/register` | name 2–60, valid email, password 8–72 with a letter and a number | 201, 400, 409, 415 | Public |
| `POST /api/auth/login` | email and password; 5 failures in 15 min block that email + IP | 200, 400, 401, 403, 429 | Public |
| `POST /api/auth/logout` | valid token | 204, 401 | Logged in |
| `GET`, `PATCH /api/users/me` | name 2–60; a new password needs the current one | 200, 400, 401 | Logged in |
| `POST /api/organiser-requests`, `GET .../me` | club name, reason; one pending request at a time | 201, 400, 401, 403, 409 | Student |
| `GET`, `PATCH /api/admin/organiser-requests` | approved or rejected; decided only once | 200, 400, 401, 403, 404, 409 | Admin |
| `GET`, `PATCH /api/admin/users` | search ≤ 100 chars; role and status values; not your own account | 200, 400, 401, 403, 404 | Admin |
| `GET /api/admin/audit-logs` | action name, date | 200, 400, 401, 403 | Admin |

New accounts are always Students; a `role` sent in the body is ignored. Approving a request makes the student
an Organiser. Suspended users cannot log in.

### S2a Event Management, organiser side (Adam, `eventhub-events-manage`)

| Endpoint | Validates | Status codes | Roles |
|---|---|---|---|
| `GET /api/events/mine` | valid token | 200, 401, 403 | Organiser, Admin |
| `POST /api/events` | title, description, venue, category, start in the future, end after start, capacity 1–1000 | 201, 400, 401, 403, 415 | Organiser, Admin |
| `PUT /api/events/{id}` | same checks; not cancelled; capacity not below the number registered | 200, 400, 401, 403, 404, 409 | Owner, Admin |
| `PATCH /api/events/{id}/status` | draft, published, cancelled (cancelled is final); no publishing a past event | 200, 400, 401, 403, 404, 409 | Owner, Admin |
| `DELETE /api/events/{id}` | only if nobody is registered (checked inside DynamoDB) | 204, 401, 403, 404, 409 | Owner, Admin |

### S2b Event Catalogue (Mohamed, `eventhub-events-catalogue`)

| Endpoint | Validates | Status codes | Roles |
|---|---|---|---|
| `GET /api/events?q=&category=&date=&sort=&limit=` | every filter against an allow-list; limit 1–50 | 200, 400 | Public |
| `GET /api/events/{id}` | valid id; published events only | 200, 400, 404 | Public |
| `GET /api/categories` | – | 200 | Public |
| `POST /api/events/{id}/poster` | real PNG or JPEG (checked from the file's bytes), max 2 MB | 201, 400, 401, 403, 404, 415 | Owner, Admin |
| `GET /api/events/{id}/poster` | published event with a poster | 200, 400, 404 | Public |

A draft event answers 404, the same as an id that does not exist, so drafts cannot be found. The posters bucket
blocks public access; a poster can only be seen through a signed link that expires after 5 minutes.

### S3 Registration and Ticketing (Mohamed, `eventhub-registrations`, `eventhub-email-sender`)

| Endpoint | Validates | Status codes | Roles |
|---|---|---|---|
| `POST /api/events/{id}/registrations` | event published, a seat free, no ticket yet (one DynamoDB transaction) | 201, 400, 401, 403, 404, 409, 429 | Student |
| `GET /api/registrations/me` | user id from the token | 200, 401, 403 | Student |
| `DELETE /api/registrations/{id}` | ticket belongs to the caller and is still active | 204, 400, 401, 403, 404, 409 | Student (owner) |
| `GET /api/events/{id}/registrations` | the event belongs to the caller | 200, 400, 401, 403, 404 | Owner, Admin |
| `POST /api/checkin` | code like `ABCDE-23456`; the event belongs to the caller; a ticket works once | 200, 400, 401, 403, 404, 409, 415, 429 | Owner, Admin |

Cancelling a ticket gives the seat back in the same transaction. Asking for someone else's ticket answers 404,
because a 403 would show that the ticket exists. Ticket codes are 10 random characters (about 8 × 10¹⁴
combinations) and are not sequential. The confirmation email is sent by `eventhub-email-sender` from the SQS
queue, so registration never waits for it.

### Data model (DynamoDB, 7 tables)

| Table | Key and indexes | Main fields | Written by | Read by |
|---|---|---|---|---|
| `eventhub-users` | `id`; `email-index` | name, email, passwordHash, role, status | identity | identity, email-sender (email and name only) |
| `eventhub-organiser-requests` | `id`; `userId-index` | userId, clubName, reason, status | identity | identity |
| `eventhub-audit-logs` | `id` | action, actorId, target, ip, details, time | every Lambda | identity (admin page) |
| `eventhub-login-attempts` | `id` = ip#email, expires by itself (TTL) | count | identity | identity |
| `eventhub-events` | `id`; `organiserId-index` | title, venue, dates, capacity, registeredCount, status, posterKey | events-manage; `registeredCount` by registrations; `posterKey` by catalogue | all |
| `eventhub-categories` | `id` | name (6 seeded) | setup script | events-manage, catalogue |
| `eventhub-registrations` | `id`; `eventId-index`, `userId-index`, `ticketCode-index` | eventId, userId, ticketCode, status, checkedInAt | registrations | registrations, events-manage |

One user has many organiser requests and many registrations; one organiser has many events; one event has
many registrations and one category.

## 4. Role / permission matrix

All checks are in the backend. `requireAuth` (401) and `requireRole` (403) are in `backend/shared/auth.js`,
and each controller checks ownership. Hiding a menu link in the website is only for convenience.

| Action | Not logged in | Student | Organiser | Admin | Enforced in |
|---|---|---|---|---|---|
| Sign up, log in | Yes | – | – | – | identity |
| Own profile, change password | 401 | Yes | Yes | Yes | `requireAuth`; id from the token |
| Ask to become an organiser | 401 | Yes (one pending) | 403 | 403 | `requireRole('Student')` |
| Approve organisers, manage users, audit log | 401 | 403 | 403 | Yes (not own account) | `requireRole('Admin')` on all `/api/admin` routes |
| Create an event | 401 | 403 | Yes | Yes | `requireRole('Organiser','Admin')` |
| Edit, publish, cancel, delete an event | 401 | 403 | Own events only | Any event | `loadOwnedEvent()` |
| Browse and search published events | Yes | Yes | Yes | Yes | catalogue (no token) |
| Register, my tickets, cancel a ticket | 401 | Own tickets | 403 | 403 | `requireRole('Student')` + ownership |
| Attendee list, check-in | 401 | 403 | Own events only | Any event | `requireRole('Organiser','Admin')` + ownership |

## 5. External integration

Service: Resend email API (HTTPS), used for the registration confirmation.

Workflow: the registrations Lambda puts a job on the SQS queue `eventhub-email-queue` with the user id, event
details and ticket code, but no email address. The `eventhub-email-sender` Lambda reads the job, looks up the
address in `eventhub-users`, and calls Resend. After 3 failures a job moves to `eventhub-email-dlq` so it is
not lost. Registration never waits for the email.

Key storage: the Resend API key is stored only in Secrets Manager (`eventhub/resend-api-key`), never in the
code or Git, and only the email-sender role can read it. On Floci the key is not set, so the Lambda logs the
email instead of sending it.

## 6. Deployment approach

We chose serverless on AWS (functions plus managed services), deployed on Floci as the module requires.

| Part | Service model |
|---|---|
| Website | S3 static website hosting |
| API | API Gateway HTTP API + Lambda (Function as a Service), Express with `serverless-http` as in Lab 07 |
| Database | DynamoDB (managed NoSQL, pay per request) |
| Secrets, queue, files, logs | Secrets Manager, SQS, S3, CloudWatch |

Why it suits the project: there are no servers to patch, each student owns their own Lambdas and IAM roles,
it scales with the number of requests, it stays in the free tier on real AWS, and the whole setup is scripts,
so it can be rebuilt in minutes.

Trade-offs: the first call after a while is slow (cold start); Lambda memory is not shared, so the login
counter lives in DynamoDB; DynamoDB has no joins, so the tables are built around our queries; and we have less
control than with our own server.

Deployed URLs on Floci:
- Website: `http://localhost:4566/eventhub-web/index.html`
- API: `http://70a71e8aab.execute-api.localhost.floci.io:4566`

Deploy from nothing (Git Bash, in the project folder):

```bash
docker compose -f infra/floci/docker-compose.yml up -d
bash infra/setup-all.sh
for F in identity events-manage events-catalogue registrations email-sender; do
  bash infra/deploy-lambda.sh $F
done
bash infra/setup-email-trigger.sh
bash infra/api-gateway.sh
bash infra/deploy-frontend.sh
bash infra/create-admin.sh
bash infra/monitoring.sh
```

## 7. Threat model

| # | Threat | Category | Affected part | Control we built | Evidence |
|---|---|---|---|---|---|
| T1 | Guessing passwords on the login | Identity | S1 login | bcrypt; 429 for 15 min after 5 failures; same message for wrong email or password; alarm | S11, Fig. 1 |
| T2 | Fake, changed or expired token | Identity | All protected routes | JWT (HS256, 1 hour) with a random secret from Secrets Manager, checked on every request | S3, S24 |
| T3 | A student calls admin or organiser routes, or sends `"role":"Admin"` | Authorization | Admin and event routes | `requireRole` in the backend; role only from the token; denied calls logged | S4–S6, S25 |
| T4 | Changing an id in the URL to reach someone else's event or ticket | Application | Events, tickets | ownership check on every event and ticket (403 or 404), logged | S7, S28 |
| T5 | Injection or bad input in forms and filters | Application | All endpoints | type, length and allow-list checks; JSON only (415); 10 KB body limit | S9, S10, S20–S22 |
| T6 | A script hidden in an event title (XSS) | Application | Website pages | data shown with `textContent` only; Content-Security-Policy on every page | `frontend/` code |
| T7 | Secrets leaked in the repository or the website | Cloud configuration | Repository, website | secrets only in Secrets Manager; `.env` git-ignored; every commit checked | S12, S17 |
| T8 | One hacked Lambda reads all the data | Cloud configuration | IAM | one IAM role per Lambda with only its own tables, actions and secret | `infra/iam/` |
| T9 | Password hashes or errors leaked in answers or logs | Data | All Lambdas | `passwordHash` never returned; generic 500 message; no passwords in logs | S13, S17 |
| T10 | Two requests at the same time overbook an event | Application | Registrations | seat check and ticket written in one DynamoDB transaction | S26, S27 |
| T11 | Another website calls our API from a user's browser | Cloud configuration | API | CORS allows only our website | S15 |

## 8. Security controls

| Control | What we did | Where |
|---|---|---|
| Authentication | bcrypt (cost 10) passwords; JWT for 1 hour, sent as `Authorization: Bearer` | `backend/identity`, `shared/auth.js` |
| Authorization | roles from the token; `requireRole` on every protected route | `shared/auth.js` |
| Ownership checks | events, tickets and profiles checked against the user id in the token | controllers |
| Input validation | type, length, format and range of every field; JSON only; 10 KB limit | controllers, `shared/http.js` |
| Least privilege | one IAM role per Lambda; for example identity may delete only from `login-attempts` | `infra/iam/` |
| Secrets | JWT secret created randomly in Secrets Manager; Resend key in Secrets Manager; nothing secret in Git | `shared/secrets.js` |
| Logging | JSON request logs and an audit log; no passwords, tokens or bodies | `shared/http.js`, `shared/audit.js` |
| Monitoring | 4 metric filters and 1 alarm in CloudWatch | `infra/monitoring.sh` |
| Secure transport | HTTPS on API Gateway on real AWS; on Floci everything stays on `localhost` | – |
| Encryption at rest | on by default for DynamoDB, S3, SQS and Secrets Manager on real AWS | – |
| Browser | Content-Security-Policy; `textContent` only; token in `sessionStorage` | `frontend/` |

| AWS is responsible for | We are responsible for |
|---|---|
| Data centres, servers and network | Our code: validation, login, roles and ownership checks |
| Patching the Lambda runtime and DynamoDB | IAM: a small policy for each Lambda |
| Scaling Lambda, API Gateway, DynamoDB, S3 and SQS | Secrets: keeping them in Secrets Manager and out of Git |
| Encryption of its services and HTTPS endpoints | Settings: CORS, the posters bucket, which routes are open |
| Separating customers and stopping large attacks | Our data, logs, monitoring, recovery and tests |

Broad admin access is a bad idea: if every Lambda shared one admin role, one bug in the email Lambda could read
every password hash and delete every event. With one small role per Lambda, a problem stays inside that
Lambda. Admin accounts in the app can only be made with `create-admin.sh`, never by signing up.

---

# Implementation evidence

## 9. GitHub repository

https://github.com/aboziedd/eventhub (public)

`backend/` has one folder per Lambda (routes, controllers, services) and `backend/shared/` for the code they
share. `frontend/` is the website, `infra/` creates every AWS resource with scripts, `tests/` has the API tests
and `docs/` has our records and this report. Each step was built on its own branch and merged with a pull
request, so every commit shows who wrote it. `.env` files are git-ignored and no secret was ever committed.

## 10. Demo video

https://drive.google.com/file/d/14dCeBBneKF96u3ybaBmHEV6EAJAbR4q9/view?usp=sharing (4 min 26 s, with captions)

The video shows the full flow on the deployed system: sign up, organiser request, admin approval, creating and
publishing an event, a student registering, check-in, and deleting a booked event being refused. Then it shows
the security tests (a student opening the admin page, password guessing) and the CloudWatch alarm.

## 11. Log and monitoring evidence

What is logged: every request is one JSON line with the method, path, status code, time and user id. Security
actions (failed login, access denied, approvals) also go to the audit log, which the admin can read on the
admin page. Passwords, tokens and request bodies are never logged.

Metrics and alarm: four CloudWatch metric filters count `FailedLogins`, `BlockedLogins`, `AccessDenied` and
`ServerErrors` from the logs of all five Lambdas. The alarm `eventhub-failed-logins-high` fires at 5 or more
failed logins in 5 minutes.

![Alarm in ALARM state](screenshots/01-alarm.png)
*Figure 1: the alarm in ALARM after our test attack.*

![LOGIN_FAILED lines in CloudWatch Logs](screenshots/02-logs.png)
*Figure 2: CloudWatch Logs filtered on `LOGIN_FAILED`: five failures on one account from one IP. The password is not logged.*

![Audit log on the admin page](screenshots/03-admin-audit-log.png)
*Figure 3: the same five failures in the audit log on the admin page.*

Example of suspicious activity from our own test (summary of `bash infra/monitoring-report.sh`):

```
FailedLogins   5    BlockedLogins  2    AccessDenied  3    ServerErrors  0
Alarm eventhub-failed-logins-high: ALARM
5 failed logins each for 3 accounts, all from 127.0.0.1
```

Several accounts with exactly 5 failures from one IP is what a password-guessing script looks like. The rate
limit blocked them, which is why `BlockedLogins` went up, and the alarm changed to ALARM about 2 minutes
later. `AccessDenied` = 3 matches the 3 admin pages one student tried to open. No request crashed.

## 12. Security test table

We ran these tests against our own deployed API on Floci. The full lists are in `docs/deployment.md` (A, B and
C tests) and `docs/test-results-mohamed.md` (M tests).

| ID | Category | Test | Expected | Actual | Result | Evidence |
|---|---|---|---|---|---|---|
| S1 | No login | `GET /api/users/me` without a token | 401 | 401 | Pass | A9, Fig. 4 |
| S2 | No login | `POST /api/events` without a token | 401 | 401 | Pass | C3 |
| S3 | Token tampering | token with one character changed, or signed with a guessed secret | 401 | 401 | Pass | A10, A11 |
| S4 | Wrong role | student calls `GET /api/admin/users` | 403 | 403 | Pass | B6 |
| S5 | Wrong role | student calls `POST /api/events` | 403 | 403 | Pass | C2 |
| S6 | Privilege escalation | sign up with `"role":"Admin"` in the body | Student | Student | Pass | A1, B1 |
| S7 | Ownership | organiser B edits and deletes organiser A's event | 403, logged | 403, logged | Pass | C11, C12 |
| S8 | Ownership | admin changes their own role | 403 | 403 | Pass | B15 |
| S9 | Invalid input | end before start, capacity 0, capacity as text, unknown category | 400 | 400 | Pass | C4–C8, Fig. 5 |
| S10 | Invalid input | broken JSON, or a body that is not JSON | 400, 415 | 400, 415 | Pass | A4, A5 |
| S11 | Brute force | 5 wrong passwords, then the right one | 429 | 429 | Pass | A13 |
| S12 | Secrets | search logs for the test password and token; check commits | none | none | Pass | A16 |
| S13 | Data exposure | admin user search | no `passwordHash` | none | Pass | B13 |
| S14 | Suspended account | suspended user logs in | 403 | 403 | Pass | B17 |
| S15 | CORS | request from `http://evil.example` | not allowed | not allowed | Pass | A15 |
| S16 | Hidden route | `DELETE /api/users/me` (not in API Gateway) | 404 | 404 | Pass | A14 |
| S17 | Secrets | email and password pasted together in the email box | not logged | `(not an email)` | Pass after fix | deployment.md |
| S18 | Information leak | API response headers | no `X-Powered-By` | removed | Pass after fix | `curl -i` |
| S19 | Information leak | public request for a draft event | 404 like an unknown id | 404 | Pass | M8, M9 |
| S20 | Invalid input | `?sort=title;DROP TABLE` | 400 | 400 | Pass | M10 |
| S21 | Invalid input | `?category=../../etc/passwd` | 400 | 400 | Pass | M11 |
| S22 | Invalid input | wrong date format, `limit=9999` | 400 | 400 | Pass | M12, M13 |
| S23 | No login | register without a token | 401 | 401 | Pass | M14 |
| S24 | Token tampering | unsigned token claiming Admin | 401 | 401 | Pass | M15 |
| S25 | Wrong role | an organiser tries to register | 403 | 403 | Pass | M16 |
| S26 | Duplicate | same student registers twice | 409, count +1 only | 409, count 1 | Pass | M18, M19 |
| S27 | Race | 4 students register for the last seat at the same moment | one 201, three 409 | one 201, three 409, count 1 | Pass | M20, M21 |
| S28 | Ownership | student B cancels student A's ticket | 404, ticket kept | 404, ticket kept | Pass | M24, M25 |
| S29 | Wrong role | student uses the check-in | 403 | 403 | Pass | M26 |
| S30 | Invalid input | bad ticket code, unknown ticket code | 400, 404 | 400, 404 | Pass | M27, M28 |
| S31 | Replay | same ticket checked in twice | 200, then 409 | 200, then 409 | Pass | M29, M30 |
| S32 | Data exposure | student asks for an attendee list | 403 | 403 | Pass | M32 |
| S33 | Malicious upload | "poster" that is really `<script>` text | 400 | 400 | Pass | M38 |
| S34 | Ownership | student uploads a poster to someone's event | 403 | 403 | Pass | M40 |
| S35 | Data exposure | open the posters bucket directly | refused | refused; 5-minute link only | Pass | M41 |
| S36 | Invalid input | check-in with `text/plain`, then broken JSON | 415, 400 | 415, 400 | Pass | M42, M43 |

For S27, `tests/race-demo.sh` starts four registrations at once. Only one got the seat because the seat check
is a condition inside the same DynamoDB transaction that writes the ticket.

![Unauthenticated request refused](screenshots/07-unauthenticated-401.png)
*Figure 4 (S1): opening `/api/users/me` without logging in gives 401.*

![Event form validation](screenshots/06-event-form-validation.png)
*Figure 5 (S9): an event that ends before it starts is refused.*

## 13. Integrated testing

We deployed all five Lambdas together on one Floci stack from the merged `main` branch (28/11/2026) and
tested them as one system. The main workflow: sign up → organiser request → admin approves → organiser creates
and publishes an event → student finds it → student registers → email job → check-in → delete refused.

| ID | Step (services) | Expected | Actual | Result |
|---|---|---|---|---|
| I1 | Sign up, organiser request, admin approval, log in again as Organiser (S1) | role becomes Organiser | Organiser | Pass |
| I2 | Organiser creates and publishes an event (S2a) | 201, then 200 | 201, 200 | Pass |
| I3 | The event appears on the home page (S2a → S2b) | listed with free seats | listed | Pass |
| I4 | 45 catalogue and registration tests with S1 logins and S2a events | 45 pass | 45 pass | Pass |
| I5 | Registering sends an email job; the email Lambda finds the address (S3 → SQS → email-sender) | address found | found; not sent (no Resend key on Floci) | Pass |
| I6 | Delete an event that has a registration (S2a + S3) | 409 | 409 | Pass |
| I7 | A cancelled event in the catalogue (S2a → S2b) | 404 | 404 | Pass |
| I8 | Register for a cancelled event (S2a → S3) | 404 | 404 | Pass |
| I9 | Metric filters on all five log groups | 5 | 5 | Pass |

## 14. Cost and resource statement

| Resource | What we use | Cost on real AWS |
|---|---|---|
| Lambda | 5 functions, 128 MB, 10 s timeout | free tier |
| API Gateway | 1 HTTP API | free tier |
| DynamoDB | 7 tables, on-demand | free tier |
| S3 | 2 buckets, small files | free tier |
| SQS | 2 queues | free tier |
| Secrets Manager | 2 secrets | about $0.80 a month (the only paid item) |
| CloudWatch | 5 log groups, metric filters, 1 alarm | free tier |

On Floci everything runs on our PC and costs nothing.

How we avoid cost: nothing runs when nobody uses the app; there are no servers, no NAT gateway and no load
balancer; DynamoDB is on-demand; the JWT secret is read once and kept in memory.

More load: Lambda and DynamoDB scale by themselves, the email queue keeps registration fast, and the rate limit
and 10 KB body limit stop one user from using too much.

## 15. Recovery approach

- Configuration: every AWS resource is created by a script in `infra/`, so a deleted or broken setup is rebuilt
  by running the commands in section 6 again. We tested this: we deleted everything with `reset-all.sh`,
  rebuilt it, and the API answered again.
- IAM: the policies are files in Git; `update-policies.sh` puts them back if someone changes them.
- Data: Floci keeps the data after a restart. On real AWS we would turn on DynamoDB point-in-time recovery and
  S3 versioning.
- Compromise: if the JWT secret leaks, we put a new one in Secrets Manager and all old tokens stop working. If
  an admin account is hacked, another admin suspends it and the audit log shows what it did.

## 16. Limitations

| Limitation | Why | Improvement |
|---|---|---|
| A role change or suspension applies only when the 1-hour token expires | the role is inside the token | check the user's status in `requireAuth`, or use shorter tokens |
| No HTTPS on Floci | Floci runs on `localhost` | real AWS gives HTTPS on API Gateway |
| The alarm sends no notification | no email service on Floci | connect it to an SNS topic that emails the admins |
| The login limit is per IP + email | simple and stops guessing on one account | also limit per IP, and add a CAPTCHA |
| Admin search and audit log scan the whole table | fine for a university | add indexes and paging |
| No backups on Floci | Floci has no point-in-time recovery | use it, with S3 versioning, on real AWS |
| Token in `sessionStorage` | simple for a static site | httpOnly cookies |
| No load test | time went to security | run a k6 test as in Lab 08 |
| Floci does not enforce IAM | it is an emulator | test the policies on real AWS |

---

# Individual contribution statements

## Adam Abozied (231330)

**Owned components:** S1 Identity and Administration (`backend/identity`, Lambda `eventhub-identity`), S2a
Event Management for organisers (`backend/events-manage`, Lambda `eventhub-events-manage`), and the code all
Lambdas share (`backend/shared`).

**Functions implemented:** sign up, log in with a rate limit, log out, profile and password change, organiser
requests, admin approval, managing and suspending users, the audit log; creating, editing, publishing,
cancelling and deleting events, and "My events".

**Frontend:** the layout and menu, `api.js`, and the pages for sign up, login, profile, admin, my events and
the event form, with a Content-Security-Policy on every page.

**Backend / API:** both Lambdas as Express apps (routes → controllers → services) with `serverless-http`, as
in Lab 07; 17 endpoints with validation and status codes.

**Data operations:** DynamoDB queries by index, conditions so a request is decided once and an event with
registrations cannot be deleted, and a failed-login counter that expires by itself.

**Security controls:** bcrypt, JWT with a secret from Secrets Manager, `requireAuth` and `requireRole`,
ownership checks, input validation, the login rate limit, the audit log, the IAM policies for my two Lambdas,
and `create-admin.sh`.

**Tests:** 65 API tests (A1–A17, B1–B20, C1–C28), 15 browser tests, the recovery test and the monitoring test
(`docs/deployment.md`).

**Integration:** the shared login code is used by all five Lambdas, `docs/api-contract.md` sets the token,
error format and table owners for both of us, and the events I write are read by Mohamed's Lambdas. I reviewed
and merged Mohamed's work and ran the integrated tests.

**Important technical decisions:** one Lambda and one IAM role per service; S2 split into two Lambdas so the
catalogue can only read events; the login counter in DynamoDB because Lambda memory is not shared; delete and
approval rules checked inside DynamoDB so two requests at once cannot break them.

**Difficulties:**
- Every POST failed on Lambda but worked on my PC, because `serverless-http` gave Express the body as raw
  bytes. I added `parseLambdaBody` in `shared/http.js`.
- A failed login with the password pasted into the email box saved that text in the log. Now the log keeps the
  email only if it looks like an email (S17).
- The API sent `X-Powered-By: Express`, which tells attackers our framework. I turned it off (S18).
- Editing an IAM file did not change Floci, because the setup only creates policies, so I added
  `update-policies.sh`.

**Repository evidence:** pull requests #1–#10 and #12–#15, and Figures 1–7.

![Admin page, users](screenshots/04-admin-users.png)
*Figure 6: the admin page. The admin's own row has no buttons, because an admin cannot change their own account.*

![My events](screenshots/05-my-events.png)
*Figure 7: an organiser's "My events" page.*

## Mohamed Salim (245657)

**Owned components:** S2b Event Catalogue (`backend/events-catalogue`, Lambda `eventhub-events-catalogue`), S3
Registration and Ticketing (`backend/registrations`, Lambda `eventhub-registrations`) and the email Lambda
(`backend/email-sender`, `eventhub-email-sender`, started by SQS).

**Functions implemented:** search and filter published events, event details with free seats, categories,
poster upload and display; registering, my tickets, cancelling, the attendee list, check-in by ticket code,
and the confirmation email.

**Frontend:** the event catalogue on the home page, the event page with the Register button, the "My tickets"
page and the check-in page, all showing data with `textContent`.

**Backend / API:** two Express apps with `serverless-http`, built like `backend/identity` and using
`backend/shared`; 11 endpoints with validation and status codes, plus the SQS-started email Lambda.

**Data operations:** registering is one DynamoDB transaction that writes the ticket and adds one to
`registeredCount` only if a seat is free and the student has no ticket yet. The registration id is made from
the event id and the user id, so a second registration gets the same id and DynamoDB refuses it. Queries on
three indexes, a check-in that works once, and S3 upload and signed links for posters.

**Security controls:** `requireAuth` and `requireRole` on every route, ownership checks, 404 instead of 403
where a 403 would show that a record exists, allow-list checks on every filter, random ticket codes that work
once, posters checked by their bytes, a private posters bucket, and an audit entry for every refusal.

**Tests:** 45 tests (M1–M45) in `tests/mohamed.http`, 18 of them security tests (S19–S36), and a test with
four registrations at the same moment.

**Integration:** my Lambdas read the events that Adam's S2a writes. The only field I write back is
`registeredCount`, and my IAM policy lets the registrations role update that table only with the seat-counter
fields (`id`, `registeredCount`, `capacity`, `status`). The registrations Lambda puts
the email jobs on the queue that the email Lambda reads.

**Important technical decisions:** registering as one transaction, so an event cannot be overbooked; 404 for
other people's tickets and for drafts; the email sent through a queue, so a slow email service cannot make a
registration fail; posters checked from the first bytes of the file.

**Difficulties:**
- Floci did not start because virtualisation was off in Windows (`hypervisorlaunchtype`), and Windows needed
  `DISM /RestoreHealth` before Hyper-V worked.
- `capacity` and `status` are reserved words in DynamoDB, so they need other names in the condition.
- Floci does not enforce IAM, so a denied call cannot be shown live; the policy files in `infra/iam/` are the
  evidence.

**Repository evidence:** my commits, reviewed by Adam and merged into `main` (merge commit `48064ba`). My
files are `backend/events-catalogue/`, `backend/registrations/`, `backend/email-sender/`, the event,
my-tickets and check-in pages, `infra/setup-email-trigger.sh` and `tests/mohamed.http`.
