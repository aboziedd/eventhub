# S2b + S3 handover notes (Mohamed → Adam)

What I built, how to deploy it, and the three things in `main` that need a small change
before my parts work end to end on real AWS.

## What is new

| Path | What |
|---|---|
| `backend/registrations/` | Lambda `eventhub-registrations` — register, my tickets, cancel, attendee list, check-in |
| `backend/events-catalogue/` | Lambda `eventhub-events-catalogue` — browse/search, detail, categories, posters |
| `backend/email-sender/` | Lambda `eventhub-email-sender` — SQS consumer, calls Resend |
| `frontend/event.html`, `my-tickets.html`, `checkin.html` + their `js/` | the three new pages |
| `frontend/js/index.js` | filled in the catalogue you left as a placeholder on the home page |
| `infra/setup-email-trigger.sh` | wires the queue to the email Lambda |
| `tests/mohamed.http` | 45 cases, M1–M45 |

Both of my Lambdas follow `backend/identity` exactly: `app.js` / `lambda.js` / `server.js`,
`routes/` → `controllers/` → `services/`, `scripts/copy-shared.js` and `scripts/zip-lambda.js`,
and `package.json` with `prestart` / `predev` / `prezip`. They use `backend/shared` rather than
any middleware of their own.

## Changes I made to files you own

Kept as small as I could:

1. **`infra/api-gateway.sh`** — appended two route blocks (catalogue, registrations) and added my two
   function names to the `add-permission` loop. Nothing of yours changed.
2. **`infra/deploy-lambda.sh`** — looks up the email queue URL and adds `EMAIL_QUEUE_URL` to the Lambda
   environment. My registrations Lambda needs it; without it registration still works and the email is
   skipped with a logged warning.
3. **`frontend/js/nav.js`** — added "My tickets" for Students and "Check in" for Organiser/Admin.
4. **`frontend/css/style.css`** — appended one section at the end for the catalogue cards and poster.
5. **`docs/report/final-report.md`** — filled in the eleven `*[Mohamed: ...]*` placeholders you left.

## Two IAM changes, agreed with Adam and now in this branch

### 1. The confirmation email can now be addressed

`docs/api-contract.md` gives the JWT as `{ sub, role, name }` with no `email`, so the email Lambda had no
way to find out where to send. Agreed approach, implemented here:

- The queue message carries **no address**: `{ userId, eventId, ticketCode, eventTitle, eventVenue,
  eventStartsAt }`. An address never passes through the browser or the queue.
- `email-sender` looks the recipient up itself with `GetItem` on `eventhub-users` and a
  `ProjectionExpression` of `email, #n` (`name` is a DynamoDB reserved word), so the password hash is never
  read into the Lambda.
- `infra/iam/email-sender-policy.json` gains one statement, capped to the same three attributes:

```json
{
  "Sid": "ReadRecipientAddressOnly",
  "Effect": "Allow",
  "Action": "dynamodb:GetItem",
  "Resource": "arn:aws:dynamodb:us-east-1:000000000000:table/eventhub-users",
  "Condition": {
    "ForAllValues:StringEquals": { "dynamodb:Attributes": ["id", "email", "name"] }
  }
}
```

- If the user is not found, the Lambda logs `{"type":"email.skipped","reason":"no_recipient"}` and returns
  normally, which **deletes** the message. A user who no longer exists will not start existing, so retrying
  to the dead-letter queue would only make noise.

**One deviation worth flagging.** Adam's note said to put *only* `userId` and `eventId` in the message. The
event's title, venue and start time are in there too, because the new policy grants `eventhub-users` and
nothing else — reading the event inside `email-sender` would need a second statement for `eventhub-events`.
The registrations Lambda has already read the event by that point, so passing those three display fields
costs nothing and keeps the policy exactly as agreed. The ticket code is in the message for the same reason:
it is generated during the transaction and `email-sender` cannot read the registrations table. Say the word
and I will swap it for a second policy statement instead.

### 2. The seat counter is no longer blocked on real AWS

`UpdateSeatCounterOnly` in `infra/iam/registrations-policy.json` now lists
`["id", "registeredCount", "capacity", "status"]`. The update still writes only `registeredCount`; the other
two are read by the `ConditionExpression`, and `dynamodb:Attributes` covers condition expressions as well as
writes.

### A stale file to delete

`backend/email-sender/index.js` was an earlier name for the handler. It is now `lambda.js`, so
`infra/deploy-lambda.sh` deploys it with the same `--handler lambda.handler` as everything else. If
`index.js` is still in your checkout, delete it.

### Applying the policy changes on Floci

`setup-all.sh` uses `create-policy`, which does nothing if the policy already exists. Run
`bash infra/update-policies.sh` after pulling this branch, or the roles keep the old documents.

## A trap in api-gateway.sh, and the two scripts that work around it

`infra/api-gateway.sh` adds routes with `aws apigatewayv2 create-route`. If the route key already exists
that command **does nothing and does not change where the route points.** The script prints `exists` and
moves on, which looks like success.

An earlier build of S3 was a single Lambda called `eventhub-registrations-api`, and its routes were still in
the API. So every redeploy of the new code changed nothing: the requests kept reaching the old function.
It answered with error codes (`INVALID_TOKEN`) that do not exist anywhere in the current source, which is
what gave it away. Its cancel route was also `DELETE /api/registrations/{eventId}` (the old table used a
composite key), and two routes cannot share one path, so the correct `{id}` route could never be created.

Two scripts fix this, and both are safe to run again:

- **`infra/cleanup-old-api.sh`** — deletes only the routes and the integration that point at
  `eventhub-registrations-api`, plus any leftover `{eventId}` route. Your routes are untouched.
- **`infra/fix-routes.sh`** — uses `update-route` (not `create-route`) to make every one of my route keys
  point at the Lambda built from this repo, creating it if it is missing.

The old `eventhub-registrations-api` **function** itself is still deployed on Floci. Nothing routes to it
any more; I left it rather than deleting a function without asking. `aws lambda delete-function
--function-name eventhub-registrations-api` removes it.

## Deployment order

```bash
bash infra/setup-all.sh                          # tables, secrets, queues, buckets, roles
bash infra/deploy-mohamed.sh                     # my 3 Lambdas + email trigger + API routes
bash infra/update-policies.sh                    # IAM docs changed: create-policy alone will not update them
bash infra/cleanup-old-api.sh                    # only needed once, on a stack built before the rewrite
bash infra/fix-routes.sh                         # make sure my routes point at the new Lambdas
bash infra/deploy-frontend.sh                    # pushes the pages to S3
```

`infra/deploy-mohamed.sh` runs `deploy-lambda.sh` for `events-catalogue`, `registrations` and
`email-sender`, then `setup-email-trigger.sh`, then `api-gateway.sh`.

## Testing

```bash
bash tests/run-mohamed-tests.sh    # all 45 cases, prints a pass/fail table
bash tests/race-demo.sh            # four students, one seat, all at the same instant
```

`run-mohamed-tests.sh` builds its own fixtures (two students, one organiser, three events) so it works on a
fresh stack. It promotes its own test organiser by writing the role straight into DynamoDB, so it does not
need an Admin account. Last run on Floci: **45 passed, 0 failed**, and the concurrent race gave
1 x 201, 3 x 409, `registeredCount = 1`.

`tests/mohamed.http` is the same 45 cases for the VS Code REST Client, if you prefer to click through them.
Its setup block (S1–S10) must be run first, and the organiser account it uses must already have the
Organiser role.

Note for Git Bash users: do not use `mktemp` in these scripts. It returns an MSYS path like `/tmp/tmp.AbC`
that the Windows build of `node` cannot open, so every JSON read comes back empty and every test fails for
the wrong reason. The scripts write to a file in the project folder instead.

## Known limitation I would rather state than hide

The rate limiter in `backend/registrations/services/rateLimitService.js` counts in the Lambda container's
memory, so it only slows an attacker per warm container. A shared counter needs its own DynamoDB table and
my role is deliberately not granted one. The comment in the file says this. The real protections are the
DynamoDB conditions (duplicate, capacity, check-in-once) and the size of the ticket-code space, and those
do not depend on the limiter at all.
