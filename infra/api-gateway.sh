#!/usr/bin/env bash
# Creates the HTTP API in front of our Lambdas (same commands as Lab 07 Part 3, Way B).
#   bash infra/api-gateway.sh
# Safe to run again: existing routes are skipped. Add new routes to the lists below.
export AWS_PROFILE=floci AWS_PAGER="" MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."

echo "1/4 Create the API (or reuse it if it exists)"
source infra/api-vars.sh > /dev/null
if [ -z "$API_ID" ]; then
  API_ID=$(aws apigatewayv2 create-api --name eventhub-http-api \
    --protocol-type HTTP --query ApiId --output text)
fi
echo "  API_ID=$API_ID"

# An "integration" links the API to one Lambda. This looks for the one we made before
# (by the Lambda's ARN) and only creates it the first time, so re-running makes no duplicates.
connect() {
  FN_ARN=arn:aws:lambda:us-east-1:000000000000:function:$1
  ID=$(aws apigatewayv2 get-integrations --api-id $API_ID \
    --query "Items[?IntegrationUri=='$FN_ARN'].IntegrationId | [0]" --output text)
  if [ "$ID" = "None" ]; then
    ID=$(aws apigatewayv2 create-integration --api-id $API_ID \
      --integration-type AWS_PROXY --payload-format-version 2.0 \
      --integration-uri $FN_ARN --query IntegrationId --output text)
  fi
  echo $ID
}

echo "2/4 Routes (anything not listed here gets 404 from API Gateway)"

# S1 Identity & Administration (Adam) -> eventhub-identity
IDENTITY=$(connect eventhub-identity)
for ROUTE in "GET /api/health" \
             "POST /api/auth/register" "POST /api/auth/login" "POST /api/auth/logout" \
             "GET /api/users/me" "PATCH /api/users/me" \
             "POST /api/organiser-requests" "GET /api/organiser-requests/me" \
             "GET /api/admin/users" "PATCH /api/admin/users/{id}" \
             "GET /api/admin/organiser-requests" "PATCH /api/admin/organiser-requests/{id}" \
             "GET /api/admin/audit-logs" \
             "OPTIONS /api/auth/register" "OPTIONS /api/auth/login" "OPTIONS /api/auth/logout" \
             "OPTIONS /api/users/me" "OPTIONS /api/organiser-requests" "OPTIONS /api/organiser-requests/me" \
             "OPTIONS /api/admin/users" "OPTIONS /api/admin/users/{id}" \
             "OPTIONS /api/admin/organiser-requests" "OPTIONS /api/admin/organiser-requests/{id}" \
             "OPTIONS /api/admin/audit-logs"; do
  aws apigatewayv2 create-route --api-id $API_ID --route-key "$ROUTE" \
    --target integrations/$IDENTITY > /dev/null 2>&1 && echo "  added   $ROUTE" || echo "  exists  $ROUTE"
done

# S2a Event Management, organiser side (Adam) -> eventhub-events-manage
# ("GET /api/events/mine" wins over Mohamed's "GET /api/events/{id}" because a fixed path is more specific)
EVENTS_MANAGE=$(connect eventhub-events-manage)
for ROUTE in "GET /api/events/mine" "POST /api/events" \
             "PUT /api/events/{id}" "PATCH /api/events/{id}/status" "DELETE /api/events/{id}" \
             "OPTIONS /api/events/mine" "OPTIONS /api/events" \
             "OPTIONS /api/events/{id}" "OPTIONS /api/events/{id}/status"; do
  aws apigatewayv2 create-route --api-id $API_ID --route-key "$ROUTE" \
    --target integrations/$EVENTS_MANAGE > /dev/null 2>&1 && echo "  added   $ROUTE" || echo "  exists  $ROUTE"
done

# S2b Event Catalogue, public side (Mohamed) -> eventhub-events-catalogue
# "GET /api/events" (browse) and Adam's "POST /api/events" (create) are different methods
# on the same path, so they can point at different Lambdas.
EVENTS_CATALOGUE=$(connect eventhub-events-catalogue)
for ROUTE in "GET /api/events" "GET /api/events/{id}" \
             "GET /api/categories" \
             "GET /api/events/{id}/poster" "POST /api/events/{id}/poster" \
             "OPTIONS /api/categories" "OPTIONS /api/events/{id}/poster"; do
  aws apigatewayv2 create-route --api-id $API_ID --route-key "$ROUTE" \
    --target integrations/$EVENTS_CATALOGUE > /dev/null 2>&1 && echo "  added   $ROUTE" || echo "  exists  $ROUTE"
done

# S3 Registration & Ticketing (Mohamed) -> eventhub-registrations
REGISTRATIONS=$(connect eventhub-registrations)
for ROUTE in "POST /api/events/{id}/registrations" "GET /api/events/{id}/registrations" \
             "GET /api/registrations/me" "DELETE /api/registrations/{id}" \
             "POST /api/checkin" \
             "OPTIONS /api/events/{id}/registrations" "OPTIONS /api/registrations/me" \
             "OPTIONS /api/registrations/{id}" "OPTIONS /api/checkin"; do
  aws apigatewayv2 create-route --api-id $API_ID --route-key "$ROUTE" \
    --target integrations/$REGISTRATIONS > /dev/null 2>&1 && echo "  added   $ROUTE" || echo "  exists  $ROUTE"
done

echo "3/4 Publish on stage \$default with auto-deploy"
aws apigatewayv2 create-stage --api-id $API_ID --stage-name '$default' --auto-deploy > /dev/null 2>&1

echo "4/4 Allow only this API to call each Lambda (resource policy)"
for FN in eventhub-identity eventhub-events-manage eventhub-events-catalogue eventhub-registrations; do
  aws lambda add-permission --function-name $FN --statement-id apigw-invoke \
    --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
    --source-arn "arn:aws:execute-api:us-east-1:000000000000:$API_ID/*" > /dev/null 2>&1
done

echo "API_URL=http://$API_ID.execute-api.localhost.floci.io:4566"
