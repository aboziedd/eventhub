# tests/

API tests written for the VS Code **REST Client** extension (`.http` files), one file per owner:

| File | Owner | Covers |
|---|---|---|
| `adam.http` | Adam | S1 + S2a: normal, invalid and security cases |
| `mohamed.http` | Mohamed | S3 + S2b: normal, invalid and security cases |
| `integration.http` | Both | The full flow: sign up → organiser creates event → student registers → email → check-in |

Each test case maps to a row in the security/functional test tables in the final report
(Test ID, scenario, expected result, actual result, pass/fail, evidence).
