# Deployment record (Floci)

Filled in as each step is deployed. Same idea as `docs/lab-07-deployment.md` in Lab 07.

## Step 3: first Lambda behind API Gateway (25 Nov 2026)

| Item | Value |
|---|---|
| HTTP API | `eventhub-http-api` |
| API_ID | `70a71e8aab` (changes if the API is re-created; get it with `source infra/api-vars.sh`) |
| API_URL | `http://70a71e8aab.execute-api.localhost.floci.io:4566` |
| Stage | `$default`, auto-deploy |
| Lambda | `eventhub-identity` (nodejs24.x, handler `lambda.handler`, role `eventhub-identity-role`) |

| Test | Request | Expected | Actual | Result |
|---|---|---|---|---|
| T1 | `GET /api/health` (local, `npm run dev`) | 200, `runtime: pc` | 200, `runtime: pc` | Pass |
| T2 | `GET /api/health` through API Gateway | 200, `runtime: lambda` | 200, `runtime: lambda` (first call 64 s cold start, then 0.02 s) | Pass |
| T3 | `DELETE /api/health` (route not declared) | 404 from API Gateway | 404 `{"message":"Not Found"}` | Pass |
| T4 | `GET /api/users` (not routed yet) | 404 from API Gateway | 404 `{"message":"Not Found"}` | Pass |
| T5 | CloudWatch Logs `/aws/lambda/eventhub-identity` | request lines appear | `GET /api/health` lines with request ids | Pass |

### Recovery test (26 Nov 2026)

Deleted everything and rebuilt it from the repository only:

```bash
bash infra/reset-all.sh --yes          # deletes tables, secrets, queues, buckets, roles, Lambdas
bash infra/setup-all.sh                # rebuilds all resources
bash infra/deploy-lambda.sh identity   # redeploys the Lambda
bash infra/api-gateway.sh              # reconnects routes and permissions
```

Result: all 7 tables (with indexes), categories, both secrets, both queues (dead-letter link kept),
both buckets and all 5 roles came back, and `GET /api/health` answered 200 again.
Note: data stored in the tables is not restored by this (only the structure). A new JWT secret is
generated, so users have to log in again.

## Step 4: S1 sign up, login, logout, my profile (26 Nov 2026)

Deployed `eventhub-identity` with routes `POST /api/auth/register`, `POST /api/auth/login`,
`POST /api/auth/logout`, `GET /api/users/me` (+ `OPTIONS` for CORS). Tests in `tests/adam.http`, run against the deployed API.

| Test | Scenario | Expected | Actual | Result |
|---|---|---|---|---|
| A1 | Register with `"role":"Admin"` in the body | 201, role `Student` | 201, role `Student` | Pass |
| A2 | Register the same email again | 409 `EMAIL_TAKEN` | 409 | Pass |
| A3 | Invalid email | 400 `VALIDATION_ERROR` | 400 | Pass |
| A4 | Malformed JSON body | 400 | 400 "Request body is not valid JSON." | Pass |
| A5 | Body not JSON (`text/plain`) | 415 | 415 | Pass |
| A6 | Wrong password | 401, same message as unknown email | 401 `INVALID_CREDENTIALS` | Pass |
| A7 | Correct login | 200 + token | 200 + token (1 hour) | Pass |
| A8 | `/me` with token | 200, no password hash | 200, no hash | Pass |
| A9 | `/me` without token (unauthenticated access) | 401 | 401 `UNAUTHENTICATED` | Pass |
| A10 | `/me` with tampered token | 401 | 401 | Pass |
| A11 | Token signed with a guessed secret, claiming `Admin` | 401 | 401 | Pass |
| A12 | Logout | 204 | 204 | Pass |
| A13 | 5 wrong passwords, then the correct one (brute force) | 429 | 429 `TOO_MANY_ATTEMPTS` | Pass |
| A14 | `DELETE /api/users/me` (route not declared) | 404 from API Gateway | 404 `{"message":"Not Found"}` | Pass |
| A15 | CORS preflight from `http://localhost:4566` / from `http://evil.example` | allowed / no allow header | allowed / no header | Pass |
| A16 | Secret exposure review: password and token in CloudWatch logs | not found | 0 matches each | Pass |
| A17 | Password storage | bcrypt hash | starts with `$2b$10$` | Pass |

Problem found and fixed: on Lambda the request body arrived as raw bytes (serverless-http fills `req.body`
with a Buffer and Express 5's JSON parser then skips it), so every POST answered "Name is required".
Fixed with `parseLambdaBody` in `backend/shared/http.js`. It worked on the PC because there is no serverless-http there.

Note on A13: a successful login resets the counter, so the 5 failures must be in a row.

## Step 5: website on S3 (26 Nov 2026)

`bash infra/deploy-frontend.sh` uploads `frontend/` to the bucket `eventhub-web` (static website hosting)
and writes the current API address into `js/config.js`.
Website: `http://localhost:4566/eventhub-web/index.html` (origin `http://localhost:4566`, allowed by the API's CORS setting).

| Test | Scenario (in the browser) | Expected | Actual | Result |
|---|---|---|---|---|
| W1 | Open the site from S3 | pages, CSS and JS load (200, correct content types) | 200, `text/html`, `text/css`, `text/javascript` | Pass |
| W2 | Sign up with a new account | "Account created", then the login page | as expected | Pass |
| W3 | Log in | home page, menu shows name + role + Log out | "Browser Tester (Student)" | Pass |
| W4 | My profile | data from `GET /api/users/me` | name, email, role, date shown | Pass |
| W5 | Log out | token removed, back to login | `sessionStorage` token is null | Pass |
| W6 | Open My profile while logged out | sent to the login page | redirected to `login.html` | Pass |
| W7 | Wrong password | API message shown under the form | "Email or password is incorrect." | Pass |

Security notes: every page has a Content-Security-Policy (only our own scripts, only calls to our API),
all API text is shown with `textContent` (never `innerHTML`), and the token is in `sessionStorage`
(gone when the tab closes). Hiding menu links is only for convenience: the API checks every request.

## Step 6: S1 profile, organiser requests, admin (26 Nov 2026)

New routes: `PATCH /api/users/me`, `POST /api/organiser-requests`, `GET /api/organiser-requests/me`,
`GET /api/admin/users`, `PATCH /api/admin/users/{id}`, `GET /api/admin/organiser-requests`,
`PATCH /api/admin/organiser-requests/{id}`, `GET /api/admin/audit-logs`.
First admin created with `bash infra/create-admin.sh` (password typed hidden, only the bcrypt hash is stored).

API tests (deployed):

| Test | Scenario | Expected | Actual | Result |
|---|---|---|---|---|
| B1 | Student changes name, sends `"role":"Admin"` too | 200, role still Student | 200, Student | Pass |
| B2 | Change password with wrong current password | 400 `WRONG_PASSWORD` | 400 | Pass |
| B3 | Change password correctly | 200, old password 401, new 200 | as expected | Pass |
| B4 | Student requests organiser role | 201 pending | 201 | Pass |
| B5 | Second request while pending | 409 `REQUEST_PENDING` | 409 | Pass |
| B6 | Student calls `/api/admin/users` (unauthorized role) | 403 | 403 `FORBIDDEN` | Pass |
| B7 | Admin route without token | 401 | 401 | Pass |
| B8 | Admin lists pending requests | 200, request listed | 200 | Pass |
| B9 | Admin approves | 200 approved | 200 | Pass |
| B10 | Decide the same request again | 409 `ALREADY_DECIDED` | 409 | Pass |
| B11 | User logs in again after approval | role Organiser | Organiser | Pass |
| B12 | Organiser sends a request | 403 | 403 | Pass |
| B13 | Admin searches users | 200, no `passwordHash` | 200, no hash | Pass |
| B14 | Admin sets role `SuperAdmin` | 400 | 400 | Pass |
| B15 | Admin changes own role | 403 `CANNOT_CHANGE_SELF` | 403 | Pass |
| B16 | Admin suspends a user | 200 | 200 | Pass |
| B17 | Suspended user logs in | 403 `ACCOUNT_SUSPENDED` | 403 | Pass |
| B18 | Admin updates a user id that does not exist | 404 | 404 | Pass |
| B19 | Audit log filtered by `ORGANISER_APPROVED` | only that action | 1 entry, all match | Pass |
| B20 | Audit log `from=yesterday` | 400 | 400 | Pass |

Browser tests:

| Test | Scenario | Result |
|---|---|---|
| W8 | Student sends an organiser request from My profile; form hides while pending | Pass (after fixing CSS: `[hidden]` was overridden by `form { display: grid }`) |
| W9 | Student opens `admin.html` by typing the address | no Admin link, API message "You do not have permission to do this.", no data shown: Pass |
| W10 | Admin opens the admin page, approves the request | "Request approved.", user shown as Organiser: Pass |
| W11 | Audit log filtered to `LOGIN_FAILED` | 18 rows, all `LOGIN_FAILED`, repeated failures per account visible: Pass |

Known limitation: the role is inside the login token, so a role change or suspension fully applies when the
current token expires (max 1 hour) or the user logs in again. Suspended users are refused at login straight away.
Improvement: check the user's status in the database on every request (costs one extra read per request).

## Step 7: S2a event management, organiser side (26 Nov 2026)

New Lambda `eventhub-events-manage` (role `eventhub-events-manage-role`) with routes
`GET /api/events/mine`, `POST /api/events`, `PUT /api/events/{id}`, `PATCH /api/events/{id}/status`, `DELETE /api/events/{id}`.
Test users were made through the real flow (sign up, organiser request, admin approval).

| Test | Scenario | Expected | Actual | Result |
|---|---|---|---|---|
| C1 | Organiser creates an event | 201, status draft, registeredCount 0 | 201 | Pass |
| C2 | Student creates an event (unauthorized role) | 403 | 403 | Pass |
| C3 | No token | 401 | 401 | Pass |
| C4 | End before start | 400 | 400 | Pass |
| C5 | Start in the past | 400 | 400 | Pass |
| C6 | Capacity 0 | 400 | 400 | Pass |
| C7 | Unknown category | 400 | 400 | Pass |
| C8 | Capacity sent as text (wrong type) | 400 | 400 | Pass |
| C9 | Owner lists my events | 1 event, draft | 1, draft | Pass |
| C10 | Other organiser lists my events | 0 events | 0 | Pass |
| C11 | Other organiser edits the event (ownership) | 403 | 403 | Pass |
| C12 | Other organiser deletes the event (ownership) | 403 | 403 | Pass |
| C13 | Owner edits title and capacity | 200 | 200 | Pass |
| C14 | Status `live` | 400 | 400 | Pass |
| C15 | Publish | 200 published | 200 | Pass |
| C16 | Publish again | 409 `INVALID_STATUS_CHANGE` | 409 | Pass |
| C17 | Capacity 3 with 5 registered* | 409 `CAPACITY_TOO_LOW` | 409 | Pass |
| C18 | Back to draft with registrations* | 409 `HAS_REGISTRATIONS` | 409 | Pass |
| C19 | Delete with registrations* | 409 `HAS_REGISTRATIONS` | 409 | Pass |
| C20 | Cancel | 200 cancelled | 200 | Pass |
| C21 | Edit a cancelled event | 409 `EVENT_CANCELLED` | 409 | Pass |
| C22 | Publish a cancelled event | 409 | 409 | Pass |
| C23 | Admin edits another organiser's event | 200, audit `adminOverride: true` | 200, true | Pass |
| C24 | Owner deletes a draft with no registrations | 204 | 204 | Pass |
| C25 | Delete it again | 404 | 404 | Pass |
| C26 | Student calls my events | 403 | 403 | Pass |
| C27 | Admin override is in the audit log | entry with `adminOverride` | found | Pass |
| C28 | Blocked ownership attempts are in the audit log | `EVENT_ACCESS_DENIED` entries | 2 entries | Pass |

\* Registrations are not built yet (S3, Mohamed), so 5 registrations were simulated by setting
`registeredCount = 5` on the event directly with the AWS CLI. To be re-tested with real registrations.

Browser tests:

| Test | Scenario | Result |
|---|---|---|
| W12 | Approved organiser logs in again: menu shows "My events" and role Organiser | Pass |
| W13 | Create an event with the form: back on My events, draft, 0 / 25 | Pass |
| W14 | Publish from My events: message shown, buttons change to Unpublish/Cancel | Pass |
| W15 | Edit: form is filled in; end before start shows the error; capacity 30 saved | Pass |

Cancel and Delete in the browser ask for confirmation (a pop-up), so they were tested through the API (C19 to C25).

## Step 8: logging and monitoring (26 Nov 2026)

**Logging.** Every Lambda writes JSON lines to CloudWatch Logs (`/aws/lambda/<function>`):
- one request line per request: `{"type":"request","method":"GET","path":"/api/admin/users","status":403,"ms":4,"userId":"..."}`
- one audit line per security event (`LOGIN_FAILED`, `LOGIN_BLOCKED`, `ACCESS_DENIED_ROLE`, `EVENT_ACCESS_DENIED`,
  `ORGANISER_APPROVED`, `USER_UPDATED_BY_ADMIN`, `EVENT_DELETED`, ...), also stored in the `eventhub-audit-logs` table.
- Never logged: passwords, tokens, request bodies, query strings, headers (checked in A16).

**Monitoring** (`bash infra/monitoring.sh`): metric filters in namespace `EventHub` and one alarm.

| Metric | Log lines counted | What it can reveal |
|---|---|---|
| `FailedLogins` | `LOGIN_FAILED` | password guessing on one or many accounts |
| `BlockedLogins` | `LOGIN_BLOCKED` | the rate limit stopping an attacker |
| `AccessDenied` | `ACCESS_DENIED` (role or ownership) | someone probing admin/organiser routes or other users' events |
| `ServerErrors` | `"status":5xx` | the application failing |

Alarm `eventhub-failed-logins-high`: 5 or more `FailedLogins` within 5 minutes.

**Test (controlled attack on our own app):** 6 wrong passwords on one new account, then the correct password;
a Student calling `/api/admin/users`, `/api/admin/audit-logs` and `/api/events/mine`.
Answers: `401 401 401 401 401 429`, correct password also refused (blocked), Student `403 403 403`.

Output of `bash infra/monitoring-report.sh` straight after the test:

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
      3 nobody.probe@bue.edu.eg from 127.0.0.1
      ...
```

Alarm history: `INSUFFICIENT_DATA -> OK` when created, then `OK -> ALARM` about 2 minutes after the attack
(Floci evaluates alarms on a timer, like AWS).

**How to read it:** several accounts with exactly 5 failures from the same IP is the pattern of a
password-guessing script that the rate limit stopped (5 failures, then blocked). `AccessDenied` going up with
the same `userId` in the request lines means one user is trying pages their role does not allow.
`ServerErrors` at 0 means no request crashed.

Problem found and fixed: inside an Express router `req.path` only has the part after the router prefix
(`/audit-logs` instead of `/api/admin/audit-logs`), so the request log now uses `req.originalUrl` without the query string.

### Fixes found while taking the report screenshots (26 Nov 2026)

- **Password text in the audit log.** The email and password were pasted together into the email box, and the
  failed-login entry stored that text. Now the log only stores the email if it looks like an email, otherwise
  `(not an email)`. Test: login with `someone@bue.edu.eg / MySecretPass1` in the email box → log shows
  `"email":"(not an email)"`, 0 matches for `MySecretPass1` in CloudWatch Logs. Pass.
- **`X-Powered-By: Express` header** was sent by both Lambdas. Removed with `app.disable('x-powered-by')`;
  `curl -i` on `/api/users/me` and `/api/events/mine` no longer shows it. Pass.

Limitation: the alarm has no notification target (on real AWS it would send an SNS email to the admins).

Notes:
- The first call is slow because Floci downloads the Node.js Lambda runtime once (cold start).
- `{"message":"Not Found"}` comes from API Gateway (route not allowed, Lambda never ran).
  `{"error":{"code":"ROUTE_NOT_FOUND",...}}` would come from our own code.

## Step 9: all five Lambdas together (28 Nov 2026)

Mohamed's S2b and S3 merged into `main`, then deployed on the same Floci stack as S1 and S2a:

```bash
bash infra/update-policies.sh            # the registrations and email-sender policies changed
for F in identity events-manage events-catalogue registrations email-sender; do
  bash infra/deploy-lambda.sh $F
done
bash infra/setup-email-trigger.sh
bash infra/api-gateway.sh                # 15 new routes added, the old ones untouched
bash infra/deploy-frontend.sh
bash infra/monitoring.sh                 # filters now on all 5 log groups
```

Results:
- `bash tests/run-mohamed-tests.sh`: 45 passed, 0 failed, using tokens from S1 and events made by S2a.
- Email pipeline: registration → `eventhub-email-queue` → `eventhub-email-sender`, recipient found in
  `eventhub-users`, not sent because no Resend key is set. Queue 0, DLQ 0.
- Delete an event that has a real registration → 409. Cancel it → 404 in the catalogue, 404 on register.
- Home page shows the events created on the organiser pages.

Full table: section 13 of the report (I1 to I9).
