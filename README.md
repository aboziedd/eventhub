# EventHub – University Events Platform

**Cloud Computing and Cloud Security (26CSCN29H) – Group 45, Final Phase**

BUE clubs announce events on WhatsApp and Instagram, so many students miss them, and organisers cannot
limit capacity, check people in or see who changed what. EventHub is one web application where approved
organisers publish events, students register and get a ticket, and admins control who can do what.

## Team and ownership

| Student | Owns | AWS services in their component |
|---|---|---|
| Adam Abozied | S1 Identity & Administration, S2a Event Management (organiser side) | Lambda, DynamoDB, Secrets Manager, IAM, CloudWatch Logs |
| Mohamed | S3 Registration & Ticketing, S2b Event Catalogue (public side) | Lambda, DynamoDB, SQS, S3, IAM |

Full plan and task split: [docs/plan.md](docs/plan.md).

## Architecture (deployed on Floci, a local AWS emulator)

```
Browser ─► S3 static website (frontend/)
   │ fetch() + JWT
   ▼
API Gateway HTTP API ─► Lambda eventhub-identity       (S1)
                     ─► Lambda eventhub-events         (S2)
                     ─► Lambda eventhub-registrations  (S3) ─► SQS ─► Lambda email-sender ─► Resend API
All Lambdas ─► DynamoDB tables · Secrets Manager · CloudWatch Logs · one IAM role each (least privilege)
```

## Folders

| Folder | Contents |
|---|---|
| `backend/` | One Express app per Lambda + shared auth/logging code |
| `frontend/` | HTML/CSS/JS website uploaded to S3 |
| `infra/` | Floci setup: tables, IAM policies, secrets, one-command setup script |
| `tests/` | REST Client `.http` test files (normal, invalid, security) |
| `docs/` | Plan, API contract, threat model, test results, report evidence |

## Rules for this repository

1. **No secrets, ever.** Real values live in `backend/.env` (git-ignored) and in Secrets Manager. Only `.env.example` (empty values) is committed. Run `git status` before every commit.
2. **Work on your own branch** (`feature/adam-...` or `feature/mohamed-...`) and merge into `main` through a pull request.
3. **Small, clear commits**, e.g. `S1: add POST /api/auth/login with rate limit`.

## Run it

Setup instructions will be added as the infrastructure scripts are written (Step 2 of the plan).
