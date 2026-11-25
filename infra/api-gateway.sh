#!/usr/bin/env bash
# Creates (or updates) the HTTP API in front of our Lambdas (Lab 07 Part 3, Way B).
#   bash infra/api-gateway.sh
# Reads infra/routes.txt. Run it again after adding routes: existing ones are skipped.
source "$(dirname "$0")/api-vars.sh" > /dev/null

echo "1/4 HTTP API"
if [ -z "$API_ID" ]; then
  API_ID=$(aws apigatewayv2 create-api --name "$API_NAME" --protocol-type HTTP --query ApiId --output text)
  echo "  created $API_NAME ($API_ID)"
else
  echo "  [skip] $API_NAME exists ($API_ID)"
fi

# One integration per Lambda: "requests for these routes go to this function"
integration_for() {
  local fn=$1
  local uri="arn:aws:lambda:$AWS_REGION:$ACCOUNT:function:$fn"
  local id
  id=$(aws apigatewayv2 get-integrations --api-id "$API_ID" \
         --query "Items[?IntegrationUri=='$uri'].IntegrationId | [0]" --output text)
  if [ -z "$id" ] || [ "$id" = "None" ]; then
    id=$(aws apigatewayv2 create-integration --api-id "$API_ID" \
           --integration-type AWS_PROXY --payload-format-version 2.0 \
           --integration-uri "$uri" --query IntegrationId --output text)
  fi
  echo "$id"
}

echo "2/4 Routes from infra/routes.txt"
EXISTING=$(aws apigatewayv2 get-routes --api-id "$API_ID" --query 'Items[].RouteKey' --output text)
FUNCTIONS=""
while read -r METHOD ROUTE_PATH FOLDER; do
  case "$METHOD" in ''|\#*) continue ;; esac        # skip empty lines and comments
  FN="$PREFIX-$FOLDER"
  KEY="$METHOD $ROUTE_PATH"
  if echo "$EXISTING" | tr '\t' '\n' | grep -qxF "$KEY"; then
    echo "  [skip] $KEY"
  else
    INTEGRATION_ID=$(integration_for "$FN")
    aws apigatewayv2 create-route --api-id "$API_ID" --route-key "$KEY" \
      --target "integrations/$INTEGRATION_ID" > /dev/null
    echo "  [ok]   $KEY -> $FN"
  fi
  FUNCTIONS="$FUNCTIONS $FN"
done < infra/routes.txt

echo "3/4 Stage \$default (auto-deploy)"
if aws apigatewayv2 get-stage --api-id "$API_ID" --stage-name '$default' > /dev/null 2>&1; then
  echo "  [skip] \$default exists"
else
  aws apigatewayv2 create-stage --api-id "$API_ID" --stage-name '$default' --auto-deploy > /dev/null
  echo "  [ok]   \$default"
fi

echo "4/4 Allow ONLY this API to call each Lambda (resource policy)"
for FN in $(echo "$FUNCTIONS" | tr ' ' '\n' | sort -u); do
  aws lambda add-permission --function-name "$FN" --statement-id apigw-invoke \
    --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
    --source-arn "arn:aws:execute-api:$AWS_REGION:$ACCOUNT:$API_ID/*" > /dev/null 2>&1 \
    && echo "  [ok]   $FN" || echo "  [skip] $FN (permission already added)"
done

echo "API_URL=http://$API_ID.execute-api.localhost.floci.io:4566"
