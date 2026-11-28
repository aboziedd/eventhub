#!/usr/bin/env bash
# Proves the SQS -> email-sender chain works, including the recipient lookup.
#   bash tests/email-pipeline-check.sh
#
# Registers a student, then reads the email-sender's CloudWatch logs. With no real Resend
# key configured the Lambda stops just before the HTTPS call and logs
#   {"type":"email.skipped","reason":"no_api_key","recipientResolved":true}
# "recipientResolved":true is the proof: the GetItem on eventhub-users with the
# ProjectionExpression succeeded, so the new IAM statement and the projection both work.
set -u
export AWS_PROFILE=floci AWS_PAGER="" MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."
source infra/api-vars.sh > /dev/null
API=$API_URL
P='Passw0rd!'
ORG="m.test.organiser@bue.edu.eg"
E="m.mailcheck$RANDOM@bue.edu.eg"
B=.mail-body.json
trap 'rm -f "$B"' EXIT

jq_() { node -e "try{console.log(require('./$B')$1||'')}catch(e){console.log('')}"; }

echo "1/4 A fresh student and a published event"
curl -s -o /dev/null -X POST "$API/api/auth/register" -H 'Content-Type: application/json' \
  -d "{\"name\":\"Mail Check\",\"email\":\"$E\",\"password\":\"$P\"}"
curl -s -o "$B" -X POST "$API/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$E\",\"password\":\"$P\"}"; T=$(jq_ .token)
curl -s -o "$B" -X POST "$API/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"email\":\"$ORG\",\"password\":\"$P\"}"; TORG=$(jq_ .token)
[ -z "$T" ] || [ -z "$TORG" ] && { echo "  login failed"; exit 1; }

curl -s -o "$B" -X POST "$API/api/events" -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TORG" \
  -d "{\"title\":\"Mail Check $RANDOM\",\"description\":\"Checks the email pipeline end to end.\",\"categoryId\":\"talk\",\"venue\":\"Main Hall\",\"startsAt\":\"2027-09-01T10:00:00.000Z\",\"endsAt\":\"2027-09-01T12:00:00.000Z\",\"capacity\":10}"
EV=$(jq_ .id)
curl -s -o /dev/null -X PATCH "$API/api/events/$EV/status" -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TORG" -d '{"status":"published"}'
echo "  event $EV"

echo "2/4 Register (this queues the email job)"
curl -s -o "$B" -X POST "$API/api/events/$EV/registrations" -H "Authorization: Bearer $T"
echo "  ticket $(jq_ .ticketCode)"

echo "3/4 Waiting for SQS to hand the batch to the Lambda..."
sleep 20

echo "4/4 What the email-sender logged"
GROUP=/aws/lambda/eventhub-email-sender
for STREAM in $(aws logs describe-log-streams --log-group-name "$GROUP" \
  --order-by LastEventTime --descending --max-items 3 \
  --query 'logStreams[].logStreamName' --output text 2>/dev/null); do
  aws logs get-log-events --log-group-name "$GROUP" --log-stream-name "$STREAM" \
    --limit 40 --query 'events[].message' --output text 2>/dev/null
done | tr '\t' '\n' | grep -E 'email\.|lookup-failed' | tail -10

echo
echo "Queue depth (should be 0 - the message was consumed):"
QU=$(aws sqs get-queue-url --queue-name eventhub-email-queue --query QueueUrl --output text)
aws sqs get-queue-attributes --queue-url "$QU" \
  --attribute-names ApproximateNumberOfMessages ApproximateNumberOfMessagesNotVisible \
  --query Attributes --output json
echo "Dead-letter queue (should be 0):"
DLQ=$(aws sqs get-queue-url --queue-name eventhub-email-dlq --query QueueUrl --output text)
aws sqs get-queue-attributes --queue-url "$DLQ" \
  --attribute-names ApproximateNumberOfMessages --query Attributes --output json
