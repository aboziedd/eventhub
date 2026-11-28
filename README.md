# EventHub – University Events Platform

**Cloud Computing and Cloud Security (26CSCN29H) – Group 45, Final Phase**

BUE clubs announce events on WhatsApp and Instagram, so many students miss them, and organisers cannot
limit capacity, check people in or see who changed what. EventHub is one web application where approved
organisers publish events, students register and get a ticket, and admins control who can do what.

## Team and ownership

| Student | Owns | AWS services in their component |
|---|---|---|
| Adam Abozied | S1 Identity & Administration, S2a Event Management (organiser side) | Lambda, DynamoDB, Secrets Manager, IAM, CloudWatch Logs |
| Mohamed Salim | S3 Registration & Ticketing, S2b Event Catalogue (public side) | Lambda, DynamoDB, SQS, S3, IAM |

Full plan and task split: [docs/plan.md](docs/plan.md).

## Architecture (deployed on Floci, a local AWS emulator)

```
Browser ─► S3 static website (frontend/)
   │ fetch() + JWT
   ▼
API Gateway HTTP API ─► Lambda eventhub-identity          (S1, Adam)
                     ─► Lambda eventhub-events-manage     (S2a, Adam)
                     ─► Lambda eventhub-events-catalogue  (S2b, Mohamed)
                     ─► Lambda eventhub-registrations     (S3, Mohamed) ─► SQS ─► Lambda email-sender ─► Resend API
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

Needs Docker Desktop, Git Bash, Node.js and the AWS CLI with the `floci` profile (see the module's Floci installation guide).

```bash
docker compose -f infra/floci/docker-compose.yml up -d   # start Floci
bash infra/setup-all.sh                                   # create tables, secrets, queues, buckets, IAM roles
bash infra/check.sh                                       # list what exists
```

Then deploy the five Lambdas, the API and the website:

```bash
for F in identity events-manage events-catalogue registrations email-sender; do
  bash infra/deploy-lambda.sh $F        # zip + deploy one Lambda
done
bash infra/setup-email-trigger.sh       # connect the email queue to eventhub-email-sender
bash infra/api-gateway.sh               # HTTP API, all routes, $default stage
bash infra/deploy-frontend.sh           # website on S3 with the current API address
bash infra/create-admin.sh              # first Admin account (password typed hidden)
bash infra/monitoring.sh                # metric filters + alarm (after each Lambda has run once)
source infra/api-vars.sh                # prints API_URL
curl $API_URL/api/health                # {"status":"ok",...,"runtime":"lambda"}
```

Website: http://localhost:4566/eventhub-web/index.html

More detail in [infra/README.md](infra/README.md). Test results are recorded in [docs/deployment.md](docs/deployment.md).
