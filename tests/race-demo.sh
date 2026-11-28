#!/usr/bin/env bash
# Sets up a one-seat event and four students, then fires all four registrations at the
# same instant. This is the evidence for report test S27: the sequential test only shows
# that the SECOND request is refused, which a sloppy read-then-write check would also pass.
set -u
export AWS_PROFILE=floci AWS_PAGER="" MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."
source infra/api-vars.sh > /dev/null
API=$API_URL
P='Passw0rd!'
ORG="m.test.organiser@bue.edu.eg"
B=.race-body.json
trap 'rm -f "$B"' EXIT

login() {
  curl -s -o "$B" -X POST "$API/api/auth/login" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"$P\"}"
  node -e "try{console.log(require('./$B').token||'')}catch(e){console.log('')}"
}

echo "Creating four students..."
TOKENS=()
for n in 1 2 3 4; do
  E="m.race$n@bue.edu.eg"
  curl -s -o /dev/null -X POST "$API/api/auth/register" -H 'Content-Type: application/json' \
    -d "{\"name\":\"Racer $n\",\"email\":\"$E\",\"password\":\"$P\"}"
  TOKENS+=("$(login "$E")")
done

TORG=$(login "$ORG")
[ -z "$TORG" ] && { echo "Could not log in as the organiser. Run tests/run-mohamed-tests.sh first."; exit 1; }

echo "Creating a one-seat event..."
curl -s -o "$B" -X POST "$API/api/events" -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TORG" \
  -d "{\"title\":\"Race Test $RANDOM\",\"description\":\"One seat, four students, all at once.\",\"categoryId\":\"workshop\",\"venue\":\"Lab B2\",\"startsAt\":\"2027-06-01T10:00:00.000Z\",\"endsAt\":\"2027-06-01T12:00:00.000Z\",\"capacity\":1}"
EVENT=$(node -e "try{console.log(require('./$B').id||'')}catch(e){console.log('')}")
[ -z "$EVENT" ] && { echo "Could not create the event:"; cat "$B"; exit 1; }
curl -s -o /dev/null -X PATCH "$API/api/events/$EVENT/status" -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $TORG" -d '{"status":"published"}'
echo "  event $EVENT, capacity 1"
echo

bash tests/race-test.sh "$API" "$EVENT" "${TOKENS[@]}"
