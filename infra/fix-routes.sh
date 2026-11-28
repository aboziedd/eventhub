#!/usr/bin/env bash
# Repoints Mohamed's API Gateway routes at the right Lambda.
#   bash infra/fix-routes.sh
#
# Why this exists: infra/api-gateway.sh uses "create-route", which does nothing if the
# route key already exists - it does NOT change where an existing route points. An earlier
# build of this project deployed a single Lambda called eventhub-registrations-api, so the
# routes created then still pointed at it and the new code was never reached.
source "$(dirname "$0")/lib.sh"

source infra/api-vars.sh > /dev/null
[ -z "$API_ID" ] && { echo "No API found. Run: bash infra/api-gateway.sh"; exit 1; }
echo "API_ID=$API_ID"

# The integration id for one function, created if it is missing
integration_for() {
  local uri=arn:aws:lambda:$AWS_REGION:$ACCOUNT:function:$1
  local id
  id=$(aws apigatewayv2 get-integrations --api-id "$API_ID" \
    --query "Items[?IntegrationUri=='$uri'].IntegrationId | [0]" --output text)
  if [ "$id" = "None" ] || [ -z "$id" ]; then
    id=$(aws apigatewayv2 create-integration --api-id "$API_ID" \
      --integration-type AWS_PROXY --payload-format-version 2.0 \
      --integration-uri "$uri" --query IntegrationId --output text)
  fi
  echo "$id"
}

CATALOGUE=$(integration_for "$FN_EVENTS_CATALOGUE")
REGISTRATIONS=$(integration_for "$FN_REGISTRATIONS")
echo "  catalogue    -> $CATALOGUE"
echo "  registrations-> $REGISTRATIONS"
echo

repoint() {   # repoint <integration id> <route key...>
  local target=$1; shift
  for KEY in "$@"; do
    local ROUTE_ID
    ROUTE_ID=$(aws apigatewayv2 get-routes --api-id "$API_ID" \
      --query "Items[?RouteKey=='$KEY'].RouteId | [0]" --output text)
    if [ "$ROUTE_ID" = "None" ] || [ -z "$ROUTE_ID" ]; then
      aws apigatewayv2 create-route --api-id "$API_ID" --route-key "$KEY" \
        --target "integrations/$target" > /dev/null && echo "  created  $KEY"
    else
      aws apigatewayv2 update-route --api-id "$API_ID" --route-id "$ROUTE_ID" \
        --target "integrations/$target" > /dev/null && echo "  repointed $KEY"
    fi
  done
}

echo "S2b Event Catalogue:"
repoint "$CATALOGUE" \
  "GET /api/events" "GET /api/events/{id}" "GET /api/categories" \
  "GET /api/events/{id}/poster" "POST /api/events/{id}/poster" \
  "OPTIONS /api/categories" "OPTIONS /api/events/{id}/poster"

echo
echo "S3 Registration & Ticketing:"
repoint "$REGISTRATIONS" \
  "POST /api/events/{id}/registrations" "GET /api/events/{id}/registrations" \
  "GET /api/registrations/me" "DELETE /api/registrations/{id}" "POST /api/checkin" \
  "OPTIONS /api/events/{id}/registrations" "OPTIONS /api/registrations/me" \
  "OPTIONS /api/registrations/{id}" "OPTIONS /api/checkin"

echo
echo "Letting this API call both functions:"
for FN in "$FN_EVENTS_CATALOGUE" "$FN_REGISTRATIONS"; do
  aws lambda add-permission --function-name "$FN" --statement-id apigw-invoke \
    --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
    --source-arn "arn:aws:execute-api:$AWS_REGION:$ACCOUNT:$API_ID/*" > /dev/null 2>&1
  echo "  $FN"
done

echo
echo "Done. Every route of mine now points at the Lambda built from this repo."
