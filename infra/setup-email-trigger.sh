#!/usr/bin/env bash
# Connects the email queue to the email-sender Lambda (Lab 08 pattern).
#   bash infra/setup-email-trigger.sh
# Run it AFTER setup-all.sh (which makes the queue) and after
#   bash infra/deploy-lambda.sh email-sender
# Safe to run again: if the trigger already exists, nothing changes.
source "$(dirname "$0")/lib.sh"

QUEUE_ARN="arn:aws:sqs:$AWS_REGION:$ACCOUNT:$Q_EMAIL"

echo "1/2 Check the Lambda and the queue exist"
aws lambda get-function --function-name "$FN_EMAIL" > /dev/null 2>&1 || {
  echo "  $FN_EMAIL is not deployed yet. Run: bash infra/deploy-lambda.sh email-sender"
  exit 1
}
aws sqs get-queue-url --queue-name "$Q_EMAIL" > /dev/null 2>&1 || {
  echo "  queue $Q_EMAIL is missing. Run: bash infra/setup-all.sh"
  exit 1
}

echo "2/2 Point $Q_EMAIL at $FN_EMAIL"
EXISTING=$(aws lambda list-event-source-mappings --function-name "$FN_EMAIL" \
  --query "EventSourceMappings[?EventSourceArn=='$QUEUE_ARN'].UUID | [0]" --output text)

if [ "$EXISTING" = "None" ] || [ -z "$EXISTING" ]; then
  aws lambda create-event-source-mapping \
    --function-name "$FN_EMAIL" \
    --event-source-arn "$QUEUE_ARN" \
    --batch-size 5 \
    --maximum-batching-window-in-seconds 5 \
    --function-response-types ReportBatchItemFailures > /dev/null
  echo "  trigger created (batch of 5, partial failures reported)"
else
  echo "  trigger already exists ($EXISTING)"
fi

echo
echo "Done. Watch it work with:"
echo "  aws logs tail /aws/lambda/$FN_EMAIL --follow"
