#!/usr/bin/env bash
# Proves the capacity check really is atomic (report section 12, test S27).
#
# tests/mohamed.http sends M20 and M21 one after the other, which only shows that the
# SECOND request is refused. That would also pass with a sloppy read-then-write check.
# This script fires N registrations at the SAME instant at an event with ONE seat.
# A correct implementation answers exactly one 201 and N-1 409s, and registeredCount
# must end at exactly 1 - never 2, never more.
#
#   bash tests/race-test.sh <API_URL> <eventId> <token1> <token2> [token3 ...]
#
# Get the API URL with:  source infra/api-vars.sh
set -u

API=${1:?API_URL}
EVENT=${2:?eventId}
shift 2
TOKENS=("$@")
[ ${#TOKENS[@]} -lt 2 ] && { echo "Need at least two student tokens"; exit 1; }

TMP=.race-tmp
mkdir -p "$TMP"
echo "Firing ${#TOKENS[@]} registrations at event $EVENT at the same moment..."

# All requests are started in the background before any of them is waited on,
# so they hit DynamoDB together rather than one after another.
i=0
for TOKEN in "${TOKENS[@]}"; do
  i=$((i + 1))
  (
    curl -s -o "$TMP/body.$i" -w '%{http_code}' \
      -X POST "$API/api/events/$EVENT/registrations" \
      -H "Authorization: Bearer $TOKEN" > "$TMP/code.$i"
  ) &
done
wait

echo
CREATED=0
FULL=0
OTHER=0
for n in $(seq 1 $i); do
  CODE=$(cat "$TMP/code.$n")
  case "$CODE" in
    201) CREATED=$((CREATED + 1)); echo "  request $n -> 201 Created" ;;
    409) FULL=$((FULL + 1));       echo "  request $n -> 409 $(grep -o '"code":"[^"]*"' "$TMP/body.$n" | head -1)" ;;
    *)   OTHER=$((OTHER + 1));     echo "  request $n -> $CODE  $(head -c 120 "$TMP/body.$n")" ;;
  esac
done

echo
echo "201 Created : $CREATED   (must be exactly 1)"
echo "409 Conflict: $FULL      (must be $((i - 1)))"
echo "other       : $OTHER     (must be 0)"

echo
echo "Seat counter now reported by the catalogue:"
curl -s "$API/api/events/$EVENT" | grep -o '"registeredCount":[0-9]*\|"capacity":[0-9]*\|"seatsLeft":[0-9]*'

rm -rf "$TMP"
echo
if [ "$CREATED" -eq 1 ] && [ "$OTHER" -eq 0 ]; then
  echo "PASS - exactly one student got the seat."
else
  echo "FAIL - the event was overbooked or something else went wrong."
  exit 1
fi
