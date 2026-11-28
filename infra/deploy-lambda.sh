#!/usr/bin/env bash
# Installs, zips and deploys ONE backend folder as a Lambda function (Lab 07 Parts 4, 5 and 8).
#   bash infra/deploy-lambda.sh identity
# First time: creates the function. After that: uploads the new code and settings.
source "$(dirname "$0")/lib.sh"

FOLDER=$1
if [ -z "$FOLDER" ] || [ ! -d "backend/$FOLDER" ]; then
  echo "Usage: bash infra/deploy-lambda.sh <backend folder>   e.g. identity"
  exit 1
fi
FN="$PREFIX-$FOLDER"
ROLE_ARN="arn:aws:iam::$ACCOUNT:role/$FN-role"

# The email queue's address is looked up, because Floci prints it only after the queue
# exists (infra/setup-all.sh step 3). The registrations Lambda needs it to queue a job.
Q_URL=$(aws sqs get-queue-url --queue-name "$Q_EMAIL" --query QueueUrl --output text 2>/dev/null)
[ "$Q_URL" = "None" ] && Q_URL=""

# Settings the Lambda reads with process.env (names only, no secrets)
ENV_VARS="Variables={NODE_ENV=production,CORS_ORIGINS=http://localhost:4566,\
USERS_TABLE=$T_USERS,ORGANISER_REQUESTS_TABLE=$T_ORG_REQUESTS,AUDIT_LOGS_TABLE=$T_AUDIT,\
LOGIN_ATTEMPTS_TABLE=$T_LOGIN_ATTEMPTS,EVENTS_TABLE=$T_EVENTS,CATEGORIES_TABLE=$T_CATEGORIES,\
REGISTRATIONS_TABLE=$T_REGISTRATIONS,POSTERS_BUCKET=$B_POSTERS,\
EMAIL_QUEUE_URL=$Q_URL,\
JWT_SECRET_NAME=$S_JWT,RESEND_SECRET_NAME=$S_RESEND}"

echo "1/3 Install and zip backend/$FOLDER"
(cd "backend/$FOLDER" && npm install --no-audit --no-fund --loglevel=error && npm run zip --silent) || exit 1

echo "2/3 Create or update Lambda $FN"
if aws lambda get-function --function-name "$FN" > /dev/null 2>&1; then
  aws lambda update-function-code --function-name "$FN" \
    --zip-file "fileb://backend/$FOLDER/lambda.zip" > /dev/null
  aws lambda wait function-updated-v2 --function-name "$FN"
  # --handler is set here as well as on create. Without it, a function created by an
  # earlier version of the project keeps its old handler for ever: the code is replaced
  # but Lambda still looks for the file the old build used, and every invocation dies
  # with Runtime.ImportModuleError. That is silent, because the deploy itself succeeds.
  aws lambda update-function-configuration --function-name "$FN" \
    --handler lambda.handler --runtime nodejs24.x \
    --environment "$ENV_VARS" > /dev/null
  aws lambda wait function-updated-v2 --function-name "$FN"
  echo "  updated $FN"
else
  aws lambda create-function --function-name "$FN" \
    --runtime nodejs24.x --handler lambda.handler \
    --role "$ROLE_ARN" \
    --zip-file "fileb://backend/$FOLDER/lambda.zip" --timeout 10 \
    --environment "$ENV_VARS" > /dev/null || exit 1
  aws lambda wait function-active-v2 --function-name "$FN"
  echo "  created $FN (role $FN-role)"
fi

echo "3/3 State: $(aws lambda get-function --function-name "$FN" --query Configuration.State --output text)"
