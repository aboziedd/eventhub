#!/usr/bin/env bash
# Finds our HTTP API by name and sets $API_ID and $API_URL (like infra/lab7-vars.sh in Lab 07).
#   source infra/api-vars.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

API_NAME=$PREFIX-http-api
API_ID=$(aws apigatewayv2 get-apis --query "Items[?Name=='$API_NAME'].ApiId | [0]" --output text 2>/dev/null)
[ "$API_ID" = "None" ] && API_ID=""
# On Floci we build the address ourselves (Lab 07 Part 3). localhost.floci.io = 127.0.0.1, this PC.
API_URL=${API_ID:+http://$API_ID.execute-api.localhost.floci.io:4566}
echo "API_ID=$API_ID"
echo "API_URL=$API_URL"
