# backend/shared/

Code every Lambda uses (owner: Adam). It is **copied into each Lambda folder** (`<lambda>/shared/`)
before running or zipping (`scripts/copy-shared.js`), so every Lambda zip is complete on its own.
Edit the files here, never the copies (the copies are git-ignored).

| File | What it does |
|---|---|
| `auth.js` | `requireAuth` (checks the login token, 401) and `requireRole(...)` (checks the role, 403) |
| `secrets.js` | Reads the JWT secret from Secrets Manager once and keeps it in memory |
| `audit.js` | Writes a security event to the `eventhub-audit-logs` table and to the logs |
| `http.js` | `requireJson` (415 if the body is not JSON) and `clientIp(req)` |

Each Lambda that uses these needs `jsonwebtoken`, `@aws-sdk/client-secrets-manager`,
`@aws-sdk/client-dynamodb` and `@aws-sdk/lib-dynamodb` in its own `package.json`.
