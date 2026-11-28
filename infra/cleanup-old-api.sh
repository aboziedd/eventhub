#!/usr/bin/env bash
# Removes the leftovers of an earlier build of S3.
#   bash infra/cleanup-old-api.sh
#
# Before the code was reorganised to match backend/identity, S3 was a single Lambda called
# "eventhub-registrations-api" and its cancel route was DELETE /api/registrations/{eventId}
# (the old table used a composite key). Those routes still sit in the API: they match the
# same paths as the new ones, so create-route quietly refuses to add the correct route and
# every request kept reaching the old function. This deletes only what points at that old
# function; Adam's routes and integrations are untouched.
source "$(dirname "$0")/lib.sh"

OLD_FN=eventhub-registrations-api
source infra/api-vars.sh > /dev/null
[ -z "$API_ID" ] && { echo "No API found."; exit 1; }

OLD_URI=arn:aws:lambda:$AWS_REGION:$ACCOUNT:function:$OLD_FN
OLD_INT=$(aws apigatewayv2 get-integrations --api-id "$API_ID" \
  --query "Items[?IntegrationUri=='$OLD_URI'].IntegrationId | [0]" --output text)

if [ "$OLD_INT" = "None" ] || [ -z "$OLD_INT" ]; then
  echo "No integration points at $OLD_FN. Nothing to clean up."
else
  echo "Old integration: $OLD_INT ($OLD_FN)"
  echo "Deleting every route that points at it:"
  aws apigatewayv2 get-routes --api-id "$API_ID" \
    --query "Items[?Target=='integrations/$OLD_INT'].[RouteId,RouteKey]" --output text |
  while read -r ROUTE_ID ROUTE_KEY; do
    [ -z "$ROUTE_ID" ] && continue
    aws apigatewayv2 delete-route --api-id "$API_ID" --route-id "$ROUTE_ID" \
      && echo "  deleted  $ROUTE_KEY"
  done
  aws apigatewayv2 delete-integration --api-id "$API_ID" --integration-id "$OLD_INT" \
    && echo "  deleted integration $OLD_INT"
fi

# Any other route left over from the old design, whatever it points at: the old cancel
# route used {eventId} where the new one uses {id}, and two routes cannot share a path.
echo
echo "Removing routes that use the old {eventId} path variable:"
aws apigatewayv2 get-routes --api-id "$API_ID" \
  --query "Items[?contains(RouteKey, 'registrations/{eventId}')].[RouteId,RouteKey]" --output text |
while read -r ROUTE_ID ROUTE_KEY; do
  [ -z "$ROUTE_ID" ] && continue
  aws apigatewayv2 delete-route --api-id "$API_ID" --route-id "$ROUTE_ID" \
    && echo "  deleted  $ROUTE_KEY"
done

echo
echo "Now run: bash infra/fix-routes.sh"
