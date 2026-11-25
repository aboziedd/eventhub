# infra/

Everything needed to build EventHub's cloud resources on **Floci** (local AWS emulator) from nothing.
Lead: **Mohamed** (deployment), with each owner writing the IAM policy for their own Lambda.

| Will contain | Purpose |
|---|---|
| `floci/docker-compose.yml` | Starts Floci (same file as the Lab 07 project) |
| `dynamodb/` | Table definitions + seed data (categories, a test admin) |
| `iam/` | One trust policy + one least-privilege policy **per Lambda** |
| `setup-all.sh` | Creates every table, role, secret, queue, bucket, Lambda and API route in one command |
| `reset-all.sh` | Deletes everything (for a clean re-test) |

Because the whole cloud setup is a script, it can be **re-created after accidental deletion or misconfiguration**:
that is our recovery approach (report section 15).
