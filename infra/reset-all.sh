#!/usr/bin/env bash
# DELETES every EventHub resource on Floci (tables and their data, secrets, queues, buckets, roles, Lambdas).
# Use it to test recovery: reset, then run setup-all.sh again.
#   bash infra/reset-all.sh --yes
source "$(dirname "$0")/lib.sh"

if [ "$1" != "--yes" ]; then
  echo "This deletes ALL EventHub data on Floci. Run again with --yes to confirm."
  exit 1
fi

for fn in $ALL_FUNCTIONS; do aws lambda delete-function --function-name "$fn" > /dev/null 2>&1 && echo "deleted lambda $fn"; done

for t in $T_USERS $T_ORG_REQUESTS $T_AUDIT $T_LOGIN_ATTEMPTS $T_EVENTS $T_CATEGORIES $T_REGISTRATIONS; do
  aws dynamodb delete-table --table-name "$t" > /dev/null 2>&1 && echo "deleted table $t"
done

for s in $S_JWT $S_RESEND; do
  aws secretsmanager delete-secret --secret-id "$s" --force-delete-without-recovery > /dev/null 2>&1 && echo "deleted secret $s"
done

for q in $Q_EMAIL $Q_EMAIL_DLQ; do
  url=$(aws sqs get-queue-url --queue-name "$q" --query QueueUrl --output text 2>/dev/null) \
    && aws sqs delete-queue --queue-url "$url" && echo "deleted queue $q"
done

for b in $B_WEB $B_POSTERS; do
  aws s3 rb "s3://$b" --force > /dev/null 2>&1 && echo "deleted bucket $b"
done

for fn in $ALL_FUNCTIONS; do
  arn="arn:aws:iam::$ACCOUNT:policy/$fn-policy"
  aws iam detach-role-policy --role-name "$fn-role" --policy-arn "$arn" > /dev/null 2>&1
  aws iam delete-role --role-name "$fn-role" > /dev/null 2>&1 && echo "deleted role $fn-role"
  aws iam delete-policy --policy-arn "$arn" > /dev/null 2>&1 && echo "deleted policy $fn-policy"
done
echo "Reset complete. Rebuild with: bash infra/setup-all.sh"
