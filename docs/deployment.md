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

Notes:
- The first call is slow because Floci downloads the Node.js Lambda runtime once (cold start).
- `{"message":"Not Found"}` comes from API Gateway (route not allowed, Lambda never ran).
  `{"error":{"code":"ROUTE_NOT_FOUND",...}}` would come from our own code.
