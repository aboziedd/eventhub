#!/usr/bin/env bash
# Shows what currently exists on Floci for EventHub (read-only: changes nothing).
#   bash infra/check.sh
source "$(dirname "$0")/lib.sh"

echo "== DynamoDB tables";  aws dynamodb list-tables --query "TableNames[?starts_with(@, '$PREFIX')]" --output text | tr '\t' '\n'
echo "== Categories";       aws dynamodb scan --table-name "$T_CATEGORIES" --query 'Items[].name.S' --output text
echo "== Secrets (names only, never values)"
aws secretsmanager list-secrets --query "SecretList[?starts_with(Name, '$PREFIX')].Name" --output text | tr '\t' '\n'
echo "== SQS queues";       aws sqs list-queues --queue-name-prefix "$PREFIX" --query 'QueueUrls' --output text | tr '\t' '\n'
echo "== S3 buckets";       aws s3api list-buckets --query "Buckets[?starts_with(Name, '$PREFIX')].Name" --output text | tr '\t' '\n'
echo "== IAM roles and their policies"
for fn in $ALL_FUNCTIONS; do
  pol=$(aws iam list-attached-role-policies --role-name "$fn-role" --query 'AttachedPolicies[].PolicyName' --output text 2>/dev/null)
  echo "  $fn-role -> ${pol:-MISSING}"
done
echo "== Lambda functions"; aws lambda list-functions --query "Functions[?starts_with(FunctionName, '$PREFIX')].FunctionName" --output text | tr '\t' '\n'
