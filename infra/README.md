# infra/

Scripts and settings that build EventHub's cloud resources on **Floci** (local AWS).
Same idea as `infra/setup-all.sh` in the Lab 07 project, but for all of EventHub.

## Files

| File | What it is |
|---|---|
| `floci/docker-compose.yml` | Starts Floci (copied from the Lab 07 project, renamed to `eventhub-floci`) |
| `lib.sh` | Every resource name in one place. All scripts load it |
| `setup-all.sh` | Creates all tables, secrets, queues, buckets and IAM roles. Safe to run again |
| `check.sh` | Lists what exists on Floci (read-only) |
| `monitoring.sh` | CloudWatch metric filters (failed logins, blocked logins, access denied, server errors) and the failed-logins alarm. Add new Lambdas to its loop |
| `monitoring-report.sh` | Prints the metric totals, the alarm state and a failed-login log query (evidence for the report) |
| `create-admin.sh` | Creates an Admin account (password typed hidden, only the hash is stored) |
| `update-policies.sh` | Pushes changed `iam/*-policy.json` files to Floci |
| `reset-all.sh --yes` | Deletes everything (used to test recovery) |
| `dynamodb/*-indexes.json` | The extra search indexes for each table |
| `dynamodb/categories-seed.json` | The 6 event categories |
| `sqs/email-queue-attributes.json` | Email queue settings, including the dead-letter queue after 3 failures |
| `deploy-lambda.sh <folder>` | Installs, zips and deploys one `backend/<folder>` as a Lambda (create or update) |
| `api-gateway.sh` | Creates the HTTP API, its routes (listed inside the script), the `$default` stage and the invoke permissions |
| `deploy-frontend.sh` | Uploads `frontend/` to the `eventhub-web` bucket with the current API address. Site: http://localhost:4566/eventhub-web/index.html |
| `setup-email-trigger.sh` | Connects `eventhub-email-queue` to the `eventhub-email-sender` Lambda (Lab 08 pattern) |
| `deploy-mohamed.sh` | Deploys the three S2b/S3 Lambdas, the email trigger and the routes in one go |
| `api-vars.sh` | `source` it to get `$API_ID` and `$API_URL` (like `lab7-vars.sh` in Lab 07) |
| `iam/trust-policy.json` | WHO may use the roles: only the Lambda service |
| `iam/<function>-policy.json` | WHAT each Lambda may do (least privilege) |

## Commands (Git Bash, inside the project folder)

```bash
docker compose -f infra/floci/docker-compose.yml up -d   # 1. start Floci
bash infra/setup-all.sh                                   # 2. build everything
bash infra/check.sh                                       # 3. see what exists
bash infra/deploy-lambda.sh identity                      # 4. deploy a Lambda (repeat for all 5 folders)
bash infra/setup-email-trigger.sh                         # 5. connect the email queue to email-sender
bash infra/api-gateway.sh                                 # 6. publish all routes
bash infra/deploy-frontend.sh                             # 7. upload the website
source infra/api-vars.sh                                  # 8. get the API address
```

The API address on Floci is `http://<API_ID>.execute-api.localhost.floci.io:4566` (Lab 07 Part 3).

Floci console: http://localhost:4566/_floci/ui (region must be `us-east-1`).

## What gets created

| Resource | Name | Used by |
|---|---|---|
| DynamoDB | `eventhub-users` (index: email) | identity |
| DynamoDB | `eventhub-organiser-requests` (index: userId) | identity |
| DynamoDB | `eventhub-audit-logs` | identity (read), all services (write) |
| DynamoDB | `eventhub-login-attempts` (auto-expires, TTL) | identity (login rate limit) |
| DynamoDB | `eventhub-events` (index: organiserId) | events-manage (write), events-catalogue + registrations (read) |
| DynamoDB | `eventhub-categories` (6 seeded) | events-catalogue, events-manage |
| DynamoDB | `eventhub-registrations` (indexes: eventId, userId, ticketCode) | registrations |
| Secrets Manager | `eventhub/jwt-secret` (random, never printed) | every Lambda that checks logins |
| Secrets Manager | `eventhub/resend-api-key` | email-sender |
| SQS | `eventhub-email-queue` → `eventhub-email-dlq` after 3 failures | registrations → email-sender |
| S3 | `eventhub-web` | the website (Step 5) |
| S3 | `eventhub-posters` (public access blocked) | events-catalogue |
| IAM | one role + one policy per Lambda (5) | see `iam/` |

## Least privilege, in short

Each Lambda gets its own role and can only touch its own tables, its own queue, its own secret and its own log group.
For example `events-catalogue` can read events but cannot create, edit or delete them, and `email-sender`
can read the queue and the Resend key but cannot see any table.

## Recovery

All resources come from this folder, so after accidental deletion or a misconfiguration:
`bash infra/reset-all.sh --yes` then `bash infra/setup-all.sh` rebuilds the same setup.
Floci also keeps data after a restart (`FLOCI_STORAGE_MODE: persistent`).

## Adding the real email key (Mohamed)

```bash
RESEND_API_KEY=re_your_key bash infra/setup-all.sh
```

The key goes straight into Secrets Manager. It is never written to a file or committed.
