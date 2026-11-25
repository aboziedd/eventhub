# backend/

The REST API. Each folder below becomes **one AWS Lambda function** behind API Gateway.
Every function is a normal Express app wrapped with `serverless-http` (the same pattern as `lambda.js` in Lab 07),
so it can also run on your PC with `npm run dev`.

| Folder | Service | Owner | Lambda name |
|---|---|---|---|
| `shared/` | Code every service uses: JWT check, role check, logger, error format | Adam (lead) | (copied into each Lambda) |
| `identity/` | S1 Identity & Administration | Adam | `eventhub-identity` |
| `events/` | S2 Event Management: write routes (Adam) + catalogue/read routes (Mohamed) | Adam + Mohamed | `eventhub-events` |
| `registrations/` | S3 Registration & Ticketing | Mohamed | `eventhub-registrations` |
| `email-sender/` | Reads the SQS queue and calls the Resend email API | Mohamed | `eventhub-email-sender` |

Secrets are **never** in this folder: they live in AWS Secrets Manager (on Floci) and in `.env` (git-ignored).
