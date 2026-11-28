| ID | Scenario | Expected | Actual | Result |
|---|---|---|---|---|
| M1 | browse published events, no login | 200 | 200 | Pass |
| M2 | category list | 200 | 200 | Pass |
| M3 | keyword search | 200 | 200 | Pass |
| M4 | filter by category | 200 | 200 | Pass |
| M5 | filter by date | 200 | 200 | Pass |
| M6 | sort by seats left | 200 | 200 | Pass |
| M7 | event detail shows seatsLeft | 200 | 200 seatsLeft | Pass |
| M8 | unknown event id | 404 | 404 | Pass |
| M9 | S19 draft event is invisible (404) | 404 | 404 EVENT_NOT_FOUND | Pass |
| M10 | S20 sort not on the allow-list | 400 | 400 VALIDATION_ERROR | Pass |
| M11 | S21 category with path traversal | 400 | 400 VALIDATION_ERROR | Pass |
| M12 | S22 malformed date | 400 | 400 VALIDATION_ERROR | Pass |
| M13 | S22 limit out of range | 400 | 400 VALIDATION_ERROR | Pass |
| M14 | S23 register with no token | 401 | 401 UNAUTHENTICATED | Pass |
| M15 | S24 register with a forged token | 401 | 401 UNAUTHENTICATED | Pass |
| M16 | S25 an Organiser tries to register | 403 | 403 FORBIDDEN | Pass |
| M17 | student registers | 201 | 201 ticketCode | Pass |
| M18 | S26 the same student registers again | 409 | 409 ALREADY_REGISTERED | Pass |
| M19 | seat counter is exactly 1 | 1 | 1 | Pass |
| M20 | student one takes the only seat | 201 | 201 | Pass |
| M21 | S27 student two on a full event | 409 | 409 EVENT_FULL | Pass |
| M22 | student one's tickets | 200 | 200 ticketCode | Pass |
| M23 | student two holds no tickets | 200 | 200 | Pass |
| M24 | S28 student two deletes student one's | 404 | 404 REGISTRATION_NOT_FOUND | Pass |
| M25 | the ticket survived | 200 | 200 registered | Pass |
| M26 | S29 a Student uses the check-in desk | 403 | 403 FORBIDDEN | Pass |
| M27 | S30 malformed ticket code | 400 | 400 VALIDATION_ERROR | Pass |
| M28 | S30 unknown ticket code | 404 | 404 TICKET_NOT_FOUND | Pass |
| M29 | organiser checks the ticket in | 200 | 200 checkedInAt | Pass |
| M30 | S31 the same ticket a second time | 409 | 409 ALREADY_CHECKED_IN | Pass |
| M31 | organiser sees their attendee list | 200 | 200 | Pass |
| M32 | S32 a Student reads the attendee list | 403 | 403 FORBIDDEN | Pass |
| M33 | cancel own ticket | 204 | 204 | Pass |
| M34 | the seat went back | 1 | 1 | Pass |
| M35 | student two takes the freed seat | 201 | 201 | Pass |
| M36 | student one re-registers, now full | 409 | 409 EVENT_FULL | Pass |
| M37 | no poster yet | 404 | 404 POSTER_NOT_FOUND | Pass |
| M38 | S33 upload a script, not an image | 400 | 400 VALIDATION_ERROR | Pass |
| M39 | upload a real PNG | 201 | 201 posterKey | Pass |
| M40 | S34 a Student replaces the poster | 403 | 403 FORBIDDEN | Pass |
| M41 | S35 poster link that expires | 200 | 200 expiresIn | Pass |
| M42 | S36 wrong Content-Type | 415 | 415 | Pass |
| M43 | S36 body that is not JSON | 400 | 400 | Pass |
| M44 | route not declared in API Gateway | 404 | 404 | Pass |
| M45 | shared health check (identity) | 200 | 200 | Pass |
