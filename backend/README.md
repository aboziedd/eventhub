# backend/

The REST API. Each folder is one **Lambda function** behind API Gateway.
Each one follows the Lab 07 structure: `app.js` (Express app), `lambda.js` (serverless-http handler),
`server.js` (run locally), `routes/`, `controllers/`, `services/`.

| Folder | Lambda | Owner | Routes |
|---|---|---|---|
| `shared/` | (copied into each Lambda) | Adam | JWT check, role check, logger, error format |
| `identity/` | `eventhub-identity` | Adam | `/api/auth/*`, `/api/users/*`, `/api/organiser-requests`, `/api/admin/*` |
| `events-manage/` | `eventhub-events-manage` | Adam | `POST/PUT/PATCH/DELETE /api/events...` |
| `events-catalogue/` | `eventhub-events-catalogue` | Mohamed | `GET /api/events`, `GET /api/events/:id`, posters |
| `registrations/` | `eventhub-registrations` | Mohamed | `/api/events/:id/registrations`, `/api/registrations/*`, `/api/checkin` |
| `email-sender/` | `eventhub-email-sender` | Mohamed | none (triggered by the SQS queue) |

No secrets in this folder. They are in Secrets Manager on Floci, and local settings go in `.env` (git-ignored).
