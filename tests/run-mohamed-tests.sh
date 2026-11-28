#!/usr/bin/env bash
# Runs every case in tests/mohamed.http against the deployed API and prints a pass/fail
# table ready to paste into section 12 of the report.
#
#   bash tests/run-mohamed-tests.sh
#
# It builds its own fixtures (two students, one organiser, three events), so it can be
# run on a fresh Floci stack. Re-running it is safe: accounts that already exist are reused.
set -u
export AWS_PROFILE=floci AWS_PAGER="" MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."

source infra/api-vars.sh > /dev/null
API=${API_URL:?Could not find the API. Run: bash infra/api-gateway.sh}
echo "API: $API"
echo

PASS=0; FAIL=0
RESULTS=""
# A file inside the project, NOT mktemp: on Git Bash mktemp returns an MSYS path like
# /tmp/tmp.AbC that the Windows build of node cannot open, so every JSON read came back empty.
BODY=.test-body.json
trap 'rm -f "$BODY"' EXIT

# req METHOD PATH [TOKEN] [JSON_BODY] -> prints the status code, body is left in $BODY
req() {
  local method=$1 path=$2 token=${3:-} body=${4:-}
  local args=(-s -o "$BODY" -w '%{http_code}' -X "$method" "$API$path")
  [ -n "$token" ] && args+=(-H "Authorization: Bearer $token")
  if [ -n "$body" ]; then args+=(-H 'Content-Type: application/json' -d "$body"); fi
  curl "${args[@]}"
}

# check ID DESCRIPTION ACTUAL_CODE EXPECTED_CODE [EXPECTED_TEXT_IN_BODY]
check() {
  local id=$1 desc=$2 actual=$3 expected=$4 needle=${5:-}
  local ok=1 detail="$actual"
  [ "$actual" != "$expected" ] && ok=0
  if [ -n "$needle" ]; then
    if grep -q "$needle" "$BODY"; then detail="$actual $needle"; else ok=0; detail="$actual (missing $needle)"; fi
  fi
  if [ $ok -eq 1 ]; then
    PASS=$((PASS+1)); printf '  \033[32mPASS\033[0m %-5s %-58s %s\n' "$id" "$desc" "$detail"
    RESULTS+="| $id | $desc | $expected | $detail | Pass |"$'\n'
  else
    FAIL=$((FAIL+1)); printf '  \033[31mFAIL\033[0m %-5s %-58s expected %s, got %s\n' "$id" "$desc" "$expected" "$detail"
    RESULTS+="| $id | $desc | $expected | $detail | **FAIL** |"$'\n'
  fi
}

json() { node -e "try{const d=JSON.parse(require('fs').readFileSync('$BODY','utf8'));console.log(d$1??'')}catch(e){console.log('')}"; }

# ---------------------------------------------------------------- fixtures
echo "Setting up fixtures..."
PW='Passw0rd!'
S1="m.test.student1@bue.edu.eg"
S2="m.test.student2@bue.edu.eg"
ORG="m.test.organiser@bue.edu.eg"

for EMAIL in "$S1" "$S2" "$ORG"; do
  req POST /api/auth/register "" "{\"name\":\"Test User\",\"email\":\"$EMAIL\",\"password\":\"$PW\"}" > /dev/null
done

# Promote the organiser directly in DynamoDB. Sign-up can only create Students, and this
# avoids needing an Admin account just to run the tests.
ORG_ID=$(aws dynamodb query --table-name eventhub-users --index-name email-index \
  --key-condition-expression "email = :e" \
  --expression-attribute-values "{\":e\":{\"S\":\"$ORG\"}}" \
  --query 'Items[0].id.S' --output text 2>/dev/null)
if [ -n "$ORG_ID" ] && [ "$ORG_ID" != "None" ]; then
  aws dynamodb update-item --table-name eventhub-users --key "{\"id\":{\"S\":\"$ORG_ID\"}}" \
    --update-expression 'SET #r = :r' --expression-attribute-names '{"#r":"role"}' \
    --expression-attribute-values '{":r":{"S":"Organiser"}}' > /dev/null 2>&1
fi

login() {
  req POST /api/auth/login "" "{\"email\":\"$1\",\"password\":\"$PW\"}" > /dev/null
  json .token
}
T1=$(login "$S1"); T2=$(login "$S2"); TORG=$(login "$ORG")
[ -z "$T1" ] && { echo "Could not log in. Is eventhub-identity deployed?"; exit 1; }
[ -z "$TORG" ] && { echo "Could not log in as the organiser."; exit 1; }
echo "  tokens obtained"

mkevent() {   # mkevent <capacity> <title> <category> <publish?>
  req POST /api/events "$TORG" "{\"title\":\"$2\",\"description\":\"Created by the automated test run.\",\"categoryId\":\"$3\",\"venue\":\"Lab B2\",\"startsAt\":\"2027-03-01T10:00:00.000Z\",\"endsAt\":\"2027-03-01T12:00:00.000Z\",\"capacity\":$1}" > /dev/null
  local id; id=$(json .id)
  if [ "$4" = "publish" ] && [ -n "$id" ]; then
    req PATCH "/api/events/$id/status" "$TORG" '{"status":"published"}' > /dev/null
  fi
  echo "$id"
}
TINY=$(mkevent 1 "One Seat Workshop $RANDOM" workshop publish)
BIG=$(mkevent 50 "Cloud Security Evening $RANDOM" talk publish)
DRAFT=$(mkevent 10 "Secret Planning Session $RANDOM" workshop draft)
if [ -z "$TINY" ] || [ -z "$BIG" ] || [ -z "$DRAFT" ]; then
  echo "Could not create the fixture events. Last response from the API:"
  cat "$BODY"; echo
  exit 1
fi
echo "  events created (tiny=$TINY big=$BIG draft=$DRAFT)"
echo

# ---------------------------------------------------------------- S2b catalogue
echo "S2b Event Catalogue"
check M1  "browse published events, no login"        "$(req GET /api/events)" 200
check M2  "category list"                            "$(req GET /api/categories)" 200
check M3  "keyword search"                           "$(req GET '/api/events?q=security')" 200
check M4  "filter by category"                       "$(req GET '/api/events?category=talk')" 200
check M5  "filter by date"                           "$(req GET '/api/events?date=2027-03-01')" 200
check M6  "sort by seats left"                       "$(req GET '/api/events?sort=seats')" 200
check M7  "event detail shows seatsLeft"             "$(req GET "/api/events/$BIG")" 200 seatsLeft
check M8  "unknown event id"                         "$(req GET /api/events/does-not-exist-123)" 404
check M9  "S19 draft event is invisible (404)"       "$(req GET "/api/events/$DRAFT")" 404 EVENT_NOT_FOUND
check M10 "S20 sort not on the allow-list"           "$(req GET '/api/events?sort=title;DROP%20TABLE')" 400 VALIDATION_ERROR
check M11 "S21 category with path traversal"         "$(req GET '/api/events?category=../../etc/passwd')" 400 VALIDATION_ERROR
check M12 "S22 malformed date"                       "$(req GET '/api/events?date=10-03-2027')" 400 VALIDATION_ERROR
check M13 "S22 limit out of range"                   "$(req GET '/api/events?limit=9999')" 400 VALIDATION_ERROR
echo

# ---------------------------------------------------------------- S3 registration
echo "S3 Registration & Ticketing"
check M14 "S23 register with no token"               "$(req POST "/api/events/$BIG/registrations")" 401 UNAUTHENTICATED
check M15 "S24 register with a forged token"         "$(req POST "/api/events/$BIG/registrations" 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJoYWNrZXIiLCJyb2xlIjoiQWRtaW4ifQ.bogus')" 401 UNAUTHENTICATED
check M16 "S25 an Organiser tries to register"       "$(req POST "/api/events/$BIG/registrations" "$TORG")" 403 FORBIDDEN

CODE=$(req POST "/api/events/$BIG/registrations" "$T1")
TICKET1_ID=$(json .id); TICKET1_CODE=$(json .ticketCode)
check M17 "student registers"                        "$CODE" 201 ticketCode
check M18 "S26 the same student registers again"     "$(req POST "/api/events/$BIG/registrations" "$T1")" 409 ALREADY_REGISTERED

req GET "/api/events/$BIG" > /dev/null
COUNT=$(json .registeredCount)
check M19 "seat counter is exactly 1"                "$COUNT" 1

CODE=$(req POST "/api/events/$TINY/registrations" "$T1"); TINY_ID=$(json .id)
check M20 "student one takes the only seat"          "$CODE" 201
check M21 "S27 student two on a full event"          "$(req POST "/api/events/$TINY/registrations" "$T2")" 409 EVENT_FULL
check M22 "student one's tickets"                    "$(req GET /api/registrations/me "$T1")" 200 ticketCode
check M23 "student two holds no tickets"             "$(req GET /api/registrations/me "$T2")" 200
check M24 "S28 student two deletes student one's"    "$(req DELETE "/api/registrations/$TICKET1_ID" "$T2")" 404 REGISTRATION_NOT_FOUND
check M25 "the ticket survived"                      "$(req GET /api/registrations/me "$T1")" 200 registered
echo

# ---------------------------------------------------------------- check-in
echo "Check-in"
check M26 "S29 a Student uses the check-in desk"     "$(req POST /api/checkin "$T1" "{\"ticketCode\":\"$TICKET1_CODE\"}")" 403 FORBIDDEN
check M27 "S30 malformed ticket code"                "$(req POST /api/checkin "$TORG" '{"ticketCode":"not-a-code"}')" 400 VALIDATION_ERROR
check M28 "S30 unknown ticket code"                  "$(req POST /api/checkin "$TORG" '{"ticketCode":"ZZZZZ-99999"}')" 404 TICKET_NOT_FOUND
check M29 "organiser checks the ticket in"           "$(req POST /api/checkin "$TORG" "{\"ticketCode\":\"$TICKET1_CODE\"}")" 200 checkedInAt
check M30 "S31 the same ticket a second time"        "$(req POST /api/checkin "$TORG" "{\"ticketCode\":\"$TICKET1_CODE\"}")" 409 ALREADY_CHECKED_IN
check M31 "organiser sees their attendee list"       "$(req GET "/api/events/$BIG/registrations" "$TORG")" 200
check M32 "S32 a Student reads the attendee list"    "$(req GET "/api/events/$BIG/registrations" "$T1")" 403 FORBIDDEN
echo

# ---------------------------------------------------------------- cancel
echo "Cancelling"
check M33 "cancel own ticket"                        "$(req DELETE "/api/registrations/$TINY_ID" "$T1")" 204
req GET "/api/events/$TINY" > /dev/null
check M34 "the seat went back"                       "$(json .seatsLeft)" 1
check M35 "student two takes the freed seat"         "$(req POST "/api/events/$TINY/registrations" "$T2")" 201
check M36 "student one re-registers, now full"       "$(req POST "/api/events/$TINY/registrations" "$T1")" 409 EVENT_FULL
echo

# ---------------------------------------------------------------- posters
echo "S2b Posters"
PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
check M37 "no poster yet"                            "$(req GET "/api/events/$BIG/poster")" 404 POSTER_NOT_FOUND
check M38 "S33 upload a script, not an image"        "$(req POST "/api/events/$BIG/poster" "$TORG" '{"dataBase64":"PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=="}')" 400 VALIDATION_ERROR
check M39 "upload a real PNG"                        "$(req POST "/api/events/$BIG/poster" "$TORG" "{\"dataBase64\":\"$PNG\"}")" 201 posterKey
check M40 "S34 a Student replaces the poster"        "$(req POST "/api/events/$BIG/poster" "$T1" "{\"dataBase64\":\"$PNG\"}")" 403 FORBIDDEN
check M41 "S35 poster link that expires"             "$(req GET "/api/events/$BIG/poster")" 200 expiresIn
echo

# ---------------------------------------------------------------- contract
echo "Contract conformance"
check M42 "S36 wrong Content-Type"                   "$(curl -s -o "$BODY" -w '%{http_code}' -X POST "$API/api/checkin" -H "Authorization: Bearer $TORG" -H 'Content-Type: text/plain' -d 'x=1')" 415
check M43 "S36 body that is not JSON"                "$(curl -s -o "$BODY" -w '%{http_code}' -X POST "$API/api/checkin" -H "Authorization: Bearer $TORG" -H 'Content-Type: application/json' -d '{ not json')" 400
check M44 "route not declared in API Gateway"        "$(req GET /api/not-a-real-route)" 404
check M45 "shared health check (identity)"            "$(req GET /api/health)" 200
echo

# ---------------------------------------------------------------- report
echo "============================================================"
echo "  PASSED: $PASS    FAILED: $FAIL    TOTAL: $((PASS+FAIL))"
echo "============================================================"
{
  echo "| ID | Scenario | Expected | Actual | Result |"
  echo "|---|---|---|---|---|"
  printf '%s' "$RESULTS"
} > docs/test-results-mohamed.md
echo
echo "Markdown table written to docs/test-results-mohamed.md"
[ $FAIL -eq 0 ] || exit 1
