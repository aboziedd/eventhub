# EventHub – Final Phase plan (team of 2)

Malak did not respond, so her S2 Event Management service and her shared tasks are split between
Adam and Mohamed. The app still has **3 services**, as the brief requires. *(To do: confirm this split
with Dr. Nayera by email.)*

## Deployment decision

The module requires deployment on **Floci** (local AWS emulator) with **at least 3 AWS services per student**.
Vercel + Neon only would count as the "minimum submission", so we use the Lab 07 / Lab 08 pattern instead:

| Layer | AWS service on Floci |
|---|---|
| Frontend | S3 static website |
| API | API Gateway HTTP API → one Lambda per service (Express + `serverless-http`) |
| Data | DynamoDB (one table per entity) |
| Secrets | Secrets Manager (JWT secret, Resend API key) |
| Async email | SQS queue → `email-sender` Lambda → Resend API (external integration) |
| Files | S3 bucket for event posters |
| Access control | One IAM role per Lambda, least privilege |
| Logs / monitoring | CloudWatch Logs + metric filter (failed logins, 403s) |

## Service ownership

### Adam: S1 Identity & Administration + S2a Event Management (organiser side)

| # | Function | Endpoint(s) |
|---|---|---|
| 1 | Sign up, log in, log out (JWT) | `POST /api/auth/register`, `POST /api/auth/login` |
| 2 | View / update own profile, change password | `GET/PATCH /api/users/me` |
| 3 | Request Organiser role; Admin approves/rejects | `POST /api/organiser-requests`, `PATCH /api/admin/organiser-requests/:id` |
| 4 | Admin manages users (search, change role, suspend) | `GET /api/admin/users`, `PATCH /api/admin/users/:id` |
| 5 | Admin views/filters the audit log | `GET /api/admin/audit-logs` |
| 6 | Organiser creates an event (draft) | `POST /api/events` |
| 7 | Organiser edits / reschedules own event | `PUT /api/events/:id` |
| 8 | Publish / unpublish / cancel own event | `PATCH /api/events/:id/status` |
| 9 | Delete own event (only if no registrations) | `DELETE /api/events/:id` |

AWS services: Lambda, DynamoDB, Secrets Manager, IAM, CloudWatch Logs.
Tables: users, organiser-requests, audit-logs, events (write).

### Mohamed: S3 Registration & Ticketing + S2b Event Catalogue (public side)

| # | Function | Endpoint(s) |
|---|---|---|
| 1 | Browse / search published events (keyword, category, date) | `GET /api/events?q=&category=&date=` |
| 2 | View event details + seats left | `GET /api/events/:id` |
| 3 | Upload / show event poster | `POST /api/events/:id/poster` (S3) |
| 4 | Student registers (capacity check, no duplicates) | `POST /api/events/:id/registrations` |
| 5 | Student views own tickets | `GET /api/registrations/me` |
| 6 | Student cancels own registration (seat released) | `DELETE /api/registrations/:id` |
| 7 | Organiser views attendee list of own event | `GET /api/events/:id/registrations` |
| 8 | Organiser checks attendees in by ticket code | `POST /api/checkin` |
| 9 | Confirmation email on registration | SQS → `email-sender` → Resend |

AWS services: Lambda, DynamoDB, SQS, S3, IAM.
Tables: registrations, categories, events (read).

**Lambdas:** S2 is two Lambdas, `eventhub-events-manage` (Adam) and `eventhub-events-catalogue` (Mohamed),
so each person owns separate functions with separate IAM roles.

**Shared table rule:** Adam's events-manage role may write `events`. Mohamed's roles may only read it,
plus two narrow updates: the seat counter (registrations) and the poster key (catalogue).
This is our least-privilege example.

## Shared tasks

| Task | Lead | Support |
|---|---|---|
| Frontend layout, navigation, `apiRequest()` helper, login pages | Adam | Mohamed |
| Authentication middleware (JWT + roles) used by all Lambdas | Adam | Mohamed |
| Logging and monitoring (CloudWatch) | Adam | Mohamed |
| Floci deployment: setup script, API Gateway, S3 website | Mohamed | Adam |
| DynamoDB tables and seed data | Mohamed | Adam |
| External integration (Resend via SQS) | Mohamed | Adam |
| Report, threat model, test tables | Both (each writes their own sections) | |

## Security tests (at least 8 in total)

| Owner | Tests |
|---|---|
| Adam | No token → 401; Student calls admin route → 403; repeated failed logins → 429; editing another organiser's event → 403/404; secrets scan of repo |
| Mohamed | Viewing another student's ticket → 403/404; registering for a full event → 409; duplicate registration → 409; invalid ticket code → 400/404; invalid search input → 400 |

## Build steps

| # | Step | Owner |
|---|---|---|
| 1 | Project folder + GitHub repo | Adam |
| 2 | Floci infrastructure script (tables, roles, secrets, queue, buckets) | Mohamed (Adam supports) |
| 3 | First Lambda + API Gateway: `/api/health` end to end | Both |
| 4 | S1 auth: register, login, JWT + role middleware | Adam |
| 5 | Frontend skeleton on S3: layout, nav, login, `apiRequest()` | Adam |
| 6 | S2a (Adam) and S3 + S2b (Mohamed) in parallel | Both |
| 7 | SQS + Resend confirmation email | Mohamed |
| 8 | Logging/monitoring evidence, security + integration tests | Both |
| 9 | Final report (16 sections), demo video (max 5 min), demo rehearsal | Both |
