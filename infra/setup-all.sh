#!/usr/bin/env bash
# Builds ALL of EventHub's cloud resources on Floci in one go.
#   Run from Git Bash:   bash infra/setup-all.sh
# Safe to run again: anything that already exists is skipped (so it also "repairs" a half-deleted setup).
# Optional: RESEND_API_KEY=re_xxx bash infra/setup-all.sh   stores the real email key in Secrets Manager.
source "$(dirname "$0")/lib.sh"

ok()   { echo "  [ok]   $1"; }
skip() { echo "  [skip] $1 (already exists)"; }

# ---------------------------------------------------------------------------
echo "0/6 Is Floci running?"
if ! curl -s http://localhost:4566/_floci/health > /dev/null; then
  echo "  Floci is not running. Start Docker Desktop, then:"
  echo "  docker compose -f infra/floci/docker-compose.yml up -d"
  exit 1
fi
[ "$(aws sts get-caller-identity --query Account --output text)" = "$ACCOUNT" ] || { echo "  Not talking to Floci - check AWS_PROFILE"; exit 1; }
ok "Floci is up and the CLI points at it (account $ACCOUNT)"

# ---------------------------------------------------------------------------
echo "1/6 DynamoDB tables"
# create_table NAME [GSI_ATTRIBUTE ...]
# Every table has the key "id". Each extra argument adds a Global Secondary Index (GSI):
# a second way to look items up, e.g. "find the user with this email" without reading the whole table.
create_table() {
  local name=$1; shift
  if aws dynamodb describe-table --table-name "$name" > /dev/null 2>&1; then skip "$name"; return; fi
  local attrs="AttributeName=id,AttributeType=S"
  local gsis=""
  for a in "$@"; do
    attrs="$attrs AttributeName=$a,AttributeType=S"
    gsis="$gsis{\"IndexName\":\"$a-index\",\"KeySchema\":[{\"AttributeName\":\"$a\",\"KeyType\":\"HASH\"}],\"Projection\":{\"ProjectionType\":\"ALL\"}},"
  done
  if [ -n "$gsis" ]; then
    aws dynamodb create-table --table-name "$name" --billing-mode PAY_PER_REQUEST \
      --attribute-definitions $attrs --key-schema AttributeName=id,KeyType=HASH \
      --global-secondary-indexes "[${gsis%,}]" > /dev/null
  else
    aws dynamodb create-table --table-name "$name" --billing-mode PAY_PER_REQUEST \
      --attribute-definitions $attrs --key-schema AttributeName=id,KeyType=HASH > /dev/null
  fi
  aws dynamodb wait table-exists --table-name "$name"
  ok "$name ${*:+(indexes: $*)}"
}
create_table "$T_USERS" email                 # log in by email
create_table "$T_ORG_REQUESTS" userId         # "does this student already have a pending request?"
create_table "$T_AUDIT"                       # read by the admin page with filters
create_table "$T_LOGIN_ATTEMPTS"              # one item per IP+email, deleted automatically (TTL)
create_table "$T_EVENTS" organiserId          # "My events" for an organiser
create_table "$T_CATEGORIES"
create_table "$T_REGISTRATIONS" eventId userId ticketCode   # attendee list / my tickets / check-in

# Failed-login counters expire on their own after the lock-out window (TTL = time to live)
aws dynamodb update-time-to-live --table-name "$T_LOGIN_ATTEMPTS" \
  --time-to-live-specification "Enabled=true,AttributeName=expiresAt" > /dev/null 2>&1 \
  && ok "$T_LOGIN_ATTEMPTS auto-expiry (TTL on expiresAt)" || skip "TTL on $T_LOGIN_ATTEMPTS"

# Seed categories (put-item overwrites, so running twice is harmless)
for c in Workshop Talk Competition Sport Trip Social; do
  id=$(echo "$c" | tr '[:upper:]' '[:lower:]')
  aws dynamodb put-item --table-name "$T_CATEGORIES" \
    --item "{\"id\":{\"S\":\"$id\"},\"name\":{\"S\":\"$c\"}}" > /dev/null
done
ok "6 categories seeded"

# ---------------------------------------------------------------------------
echo "2/6 Secrets Manager"
# The JWT secret is generated HERE, randomly, and only ever stored in Secrets Manager.
# It is never printed, written to a file or committed.
if aws secretsmanager describe-secret --secret-id "$S_JWT" > /dev/null 2>&1; then
  skip "$S_JWT"
else
  aws secretsmanager create-secret --name "$S_JWT" \
    --description "Signs EventHub login tokens (JWT)" \
    --secret-string "$(node -e "process.stdout.write(require('crypto').randomBytes(48).toString('base64'))")" > /dev/null
  ok "$S_JWT (random 48-byte value, never printed)"
fi

if aws secretsmanager describe-secret --secret-id "$S_RESEND" > /dev/null 2>&1; then
  if [ -n "$RESEND_API_KEY" ]; then
    aws secretsmanager put-secret-value --secret-id "$S_RESEND" --secret-string "$RESEND_API_KEY" > /dev/null
    ok "$S_RESEND updated with the key from RESEND_API_KEY"
  else
    skip "$S_RESEND"
  fi
else
  aws secretsmanager create-secret --name "$S_RESEND" \
    --description "Resend email API key (external integration)" \
    --secret-string "${RESEND_API_KEY:-NOT-SET}" > /dev/null
  ok "$S_RESEND ${RESEND_API_KEY:+(real key)}${RESEND_API_KEY:-(placeholder NOT-SET until Mohamed adds the real key)}"
fi

# ---------------------------------------------------------------------------
echo "3/6 SQS queues"
# Dead-letter queue first: an email job that fails 3 times is moved there instead of retrying forever.
aws sqs create-queue --queue-name "$Q_EMAIL_DLQ" > /dev/null
DLQ_URL=$(aws sqs get-queue-url --queue-name "$Q_EMAIL_DLQ" --query QueueUrl --output text)
DLQ_ARN=$(aws sqs get-queue-attributes --queue-url "$DLQ_URL" --attribute-names QueueArn --query Attributes.QueueArn --output text)
ok "$Q_EMAIL_DLQ"

REDRIVE="{\\\"deadLetterTargetArn\\\":\\\"$DLQ_ARN\\\",\\\"maxReceiveCount\\\":\\\"3\\\"}"
aws sqs create-queue --queue-name "$Q_EMAIL" \
  --attributes "{\"VisibilityTimeout\":\"60\",\"RedrivePolicy\":\"$REDRIVE\"}" > /dev/null
EMAIL_QUEUE_URL=$(aws sqs get-queue-url --queue-name "$Q_EMAIL" --query QueueUrl --output text)
ok "$Q_EMAIL -> after 3 failures goes to $Q_EMAIL_DLQ"

# ---------------------------------------------------------------------------
echo "4/6 S3 buckets"
for b in "$B_WEB" "$B_POSTERS"; do
  if aws s3api head-bucket --bucket "$b" > /dev/null 2>&1; then skip "$b"
  else aws s3api create-bucket --bucket "$b" > /dev/null && ok "$b"; fi
done
# Posters are private: the API hands them out, the public cannot list or read the bucket directly.
aws s3api put-public-access-block --bucket "$B_POSTERS" \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true \
  > /dev/null 2>&1 && ok "$B_POSTERS public access blocked" || echo "  [warn] Floci did not accept the public-access block on $B_POSTERS"
# The website bucket is turned into a static website in Step 5 (when there is a frontend to upload).

# ---------------------------------------------------------------------------
echo "5/6 IAM: one role + one least-privilege policy per Lambda"
# role  = WHO may act        (trust-policy.json: only the Lambda service may use it)
# policy = WHAT it may do    (iam/<name>-policy.json: only its own tables/queue/secret/logs)
make_role() {
  local fn=$1 file=$2
  local role="$fn-role" policy="$fn-policy"
  if aws iam get-role --role-name "$role" > /dev/null 2>&1; then skip "role $role"
  else
    aws iam create-role --role-name "$role" \
      --assume-role-policy-document file://infra/iam/trust-policy.json > /dev/null
    ok "role $role"
  fi
  local arn="arn:aws:iam::$ACCOUNT:policy/$policy"
  if aws iam get-policy --policy-arn "$arn" > /dev/null 2>&1; then
    # keep the policy in Floci identical to the file in Git: add the new version, drop the old ones
    aws iam create-policy-version --policy-arn "$arn" \
      --policy-document "file://infra/iam/$file" --set-as-default > /dev/null 2>&1
    for v in $(aws iam list-policy-versions --policy-arn "$arn" \
                 --query 'Versions[?IsDefaultVersion==`false`].VersionId' --output text 2>/dev/null); do
      aws iam delete-policy-version --policy-arn "$arn" --version-id "$v" > /dev/null 2>&1
    done
    ok "policy $policy refreshed from infra/iam/$file"
  else
    aws iam create-policy --policy-name "$policy" \
      --policy-document "file://infra/iam/$file" > /dev/null
    ok "policy $policy"
  fi
  aws iam attach-role-policy --role-name "$role" --policy-arn "$arn" > /dev/null
}
make_role "$FN_IDENTITY"         identity-policy.json
make_role "$FN_EVENTS_MANAGE"    events-manage-policy.json
make_role "$FN_EVENTS_CATALOGUE" events-catalogue-policy.json
make_role "$FN_REGISTRATIONS"    registrations-policy.json
make_role "$FN_EMAIL"            email-sender-policy.json

# ---------------------------------------------------------------------------
echo "6/6 Summary"
echo "  Email queue URL (goes in backend/.env as EMAIL_QUEUE_URL): $EMAIL_QUEUE_URL"
echo "  Next: Lambdas + API Gateway are added in Step 3."
echo "Done."
