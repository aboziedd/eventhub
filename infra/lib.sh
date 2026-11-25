#!/usr/bin/env bash
# Shared settings for every infra script. Loaded with:  source infra/lib.sh
# Keeping every resource name in ONE place means the scripts, the Lambdas (.env) and the report all agree.

# --- Talk to Floci, not real AWS ---
export AWS_PROFILE=floci          # profile created during setup: dummy key "test", endpoint http://localhost:4566
export AWS_REGION=us-east-1
export AWS_PAGER=""               # print results instead of opening a pager
export MSYS_NO_PATHCONV=1         # stop Git Bash rewriting paths like /aws/lambda/...

ACCOUNT=000000000000              # Floci's fake account id
PREFIX=eventhub                   # every resource starts with this, so it is easy to find and delete

# --- DynamoDB tables (owner) ---
T_USERS=$PREFIX-users                         # Adam  - S1 accounts
T_ORG_REQUESTS=$PREFIX-organiser-requests     # Adam  - S1 organiser role requests
T_AUDIT=$PREFIX-audit-logs                    # Adam  - S1 security audit log
T_LOGIN_ATTEMPTS=$PREFIX-login-attempts       # Adam  - S1 failed-login counter (rate limit), auto-expires
T_EVENTS=$PREFIX-events                       # Adam writes / Mohamed reads - S2
T_CATEGORIES=$PREFIX-categories               # Mohamed - S2b
T_REGISTRATIONS=$PREFIX-registrations         # Mohamed - S3

# --- Lambda functions (owner). Created in Step 3; their IAM roles are created now. ---
FN_IDENTITY=$PREFIX-identity                  # Adam
FN_EVENTS_MANAGE=$PREFIX-events-manage        # Adam
FN_EVENTS_CATALOGUE=$PREFIX-events-catalogue  # Mohamed
FN_REGISTRATIONS=$PREFIX-registrations        # Mohamed
FN_EMAIL=$PREFIX-email-sender                 # Mohamed
ALL_FUNCTIONS="$FN_IDENTITY $FN_EVENTS_MANAGE $FN_EVENTS_CATALOGUE $FN_REGISTRATIONS $FN_EMAIL"

# --- Messaging, files, secrets ---
Q_EMAIL=$PREFIX-email-queue                   # registrations -> email-sender
Q_EMAIL_DLQ=$PREFIX-email-dlq                 # emails that failed 3 times end up here
B_WEB=$PREFIX-web                             # the website (frontend/)
B_POSTERS=$PREFIX-posters                     # event poster images (private)
S_JWT=$PREFIX/jwt-secret                      # signs login tokens
S_RESEND=$PREFIX/resend-api-key               # external email API key

# Run AWS CLI commands from the project root, whatever folder the script was started from
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1
