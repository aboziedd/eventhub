#!/usr/bin/env bash
# Builds ALL of EventHub's cloud resources on Floci in one go (same idea as setup-all.sh in Lab 07).
#   bash infra/setup-all.sh
# Safe to run again: if something already exists, AWS says so and we just move on.
export AWS_PROFILE=floci AWS_PAGER="" MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."

echo "1/5 DynamoDB tables"
# Every table has the key "id". A GSI (global secondary index) is a second way to search,
# for example "find the user with this email" without reading the whole table.

aws dynamodb create-table --table-name eventhub-users \
  --attribute-definitions AttributeName=id,AttributeType=S AttributeName=email,AttributeType=S \
  --key-schema AttributeName=id,KeyType=HASH \
  --global-secondary-indexes file://infra/dynamodb/users-indexes.json \
  --billing-mode PAY_PER_REQUEST > /dev/null 2>&1

aws dynamodb create-table --table-name eventhub-organiser-requests \
  --attribute-definitions AttributeName=id,AttributeType=S AttributeName=userId,AttributeType=S \
  --key-schema AttributeName=id,KeyType=HASH \
  --global-secondary-indexes file://infra/dynamodb/organiser-requests-indexes.json \
  --billing-mode PAY_PER_REQUEST > /dev/null 2>&1

aws dynamodb create-table --table-name eventhub-audit-logs \
  --attribute-definitions AttributeName=id,AttributeType=S \
  --key-schema AttributeName=id,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST > /dev/null 2>&1

aws dynamodb create-table --table-name eventhub-login-attempts \
  --attribute-definitions AttributeName=id,AttributeType=S \
  --key-schema AttributeName=id,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST > /dev/null 2>&1

aws dynamodb create-table --table-name eventhub-events \
  --attribute-definitions AttributeName=id,AttributeType=S AttributeName=organiserId,AttributeType=S \
  --key-schema AttributeName=id,KeyType=HASH \
  --global-secondary-indexes file://infra/dynamodb/events-indexes.json \
  --billing-mode PAY_PER_REQUEST > /dev/null 2>&1

aws dynamodb create-table --table-name eventhub-categories \
  --attribute-definitions AttributeName=id,AttributeType=S \
  --key-schema AttributeName=id,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST > /dev/null 2>&1

aws dynamodb create-table --table-name eventhub-registrations \
  --attribute-definitions AttributeName=id,AttributeType=S AttributeName=eventId,AttributeType=S \
    AttributeName=userId,AttributeType=S AttributeName=ticketCode,AttributeType=S \
  --key-schema AttributeName=id,KeyType=HASH \
  --global-secondary-indexes file://infra/dynamodb/registrations-indexes.json \
  --billing-mode PAY_PER_REQUEST > /dev/null 2>&1

aws dynamodb wait table-exists --table-name eventhub-registrations

# Failed-login records delete themselves when "expiresAt" passes (TTL = time to live)
aws dynamodb update-time-to-live --table-name eventhub-login-attempts \
  --time-to-live-specification "Enabled=true,AttributeName=expiresAt" > /dev/null 2>&1

# The 6 event categories (put-item replaces the item, so running it twice is fine)
aws dynamodb batch-write-item --request-items file://infra/dynamodb/categories-seed.json > /dev/null

echo "2/5 Secrets Manager"
# The JWT secret is created randomly here and only stored in Secrets Manager.
# Nobody sees it: it is not printed, not saved in a file and not committed.
JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(48).toString('base64'))")
aws secretsmanager create-secret --name eventhub/jwt-secret \
  --secret-string "$JWT_SECRET" > /dev/null 2>&1
unset JWT_SECRET

# Resend email key: a placeholder until Mohamed adds the real key with
#   aws secretsmanager put-secret-value --secret-id eventhub/resend-api-key --secret-string re_xxx
aws secretsmanager create-secret --name eventhub/resend-api-key \
  --secret-string NOT-SET > /dev/null 2>&1

echo "3/5 SQS queues"
# The dead-letter queue keeps email jobs that failed 3 times, so they are not lost
aws sqs create-queue --queue-name eventhub-email-dlq > /dev/null
aws sqs create-queue --queue-name eventhub-email-queue \
  --attributes file://infra/sqs/email-queue-attributes.json > /dev/null

echo "4/5 S3 buckets"
aws s3api create-bucket --bucket eventhub-web > /dev/null 2>&1
aws s3api create-bucket --bucket eventhub-posters > /dev/null 2>&1
# Posters are private: only our API can read and write them
aws s3api put-public-access-block --bucket eventhub-posters \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true

echo "5/5 IAM: one role and one policy per Lambda"
# role   = WHO may use it  (trust-policy.json: only the Lambda service)
# policy = WHAT it may do  (iam/<name>-policy.json: only its own tables, queue, secret and logs)
for NAME in identity events-manage events-catalogue registrations email-sender; do
  aws iam create-role --role-name eventhub-$NAME-role \
    --assume-role-policy-document file://infra/iam/trust-policy.json > /dev/null 2>&1
  aws iam create-policy --policy-name eventhub-$NAME-policy \
    --policy-document file://infra/iam/$NAME-policy.json > /dev/null 2>&1
  aws iam attach-role-policy --role-name eventhub-$NAME-role \
    --policy-arn arn:aws:iam::000000000000:policy/eventhub-$NAME-policy
done

echo "Done. Check with: bash infra/check.sh"
