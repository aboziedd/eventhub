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

Notes:
- The first call is slow because Floci downloads the Node.js Lambda runtime once (cold start).
- `{"message":"Not Found"}` comes from API Gateway (route not allowed, Lambda never ran).
  `{"error":{"code":"ROUTE_NOT_FOUND",...}}` would come from our own code.
