# Blanket Run HTTP API

The base URL is the HTTPS API Gateway endpoint plus /api, once. Production uses the Cognito access token in Authorization as Bearer. The public health check and OPTIONS preflight need no login. All other routes require a recognized group. Identity comes from the gateway authorizer. No client role or owner field grants access.

Use JSON bodies. Supply a unique Idempotency-Key per logical write and reuse it on retries. The client coalesces identical overlapping writes and retains the key in memory for ambiguous network and server failures. Reloading the page clears that retry state. DynamoDB scopes replay by subject, role, verb and route. Use a new key when editing the body. Existing clients without a key do not get replay protection. The extraction POST never writes.

Paths below omit /api. A means admin, D donor, S shelter, V volunteer.

| Method and path | Access | Request or response |
|---|---|---|
| GET /health | Public | Service status. Does not query the table |
| GET /state, /overview | A | Aggregate records or dashboard KPIs |
| GET /collection-points | All | Depot list. Phone removed for non-admins |
| POST /collection-points | A | name, address, district, optional lat and lng. Creates both inventory rows |
| GET /inventory | A D | Available, reserved, delivered and total on site or in custody |
| POST /inventory/adjust | A | inventoryId, integer delta and reason |
| GET /donations | A D | Admin sees all. Donor sees own receipts |
| POST /donations | A D | collectionPointId, donorName, itemType, quantity, optional notes. Returns donation |
| GET /profile | S | Current organization or version zero |
| PATCH /profile | S | expectedVersion, shelterName, district, location, contactName, optional contactPhone and coordinate pair |
| POST /shelters/extract | S A | text up to 1000 characters. Returns counts, urgency and cue words |
| GET /shelters | A S | Owner scoped for shelters |
| POST /shelters | A S | shelterName, location, district, blanketsNeeded, jacketsNeeded, urgency, optional notes and coordinates |
| PATCH /shelters/{id} | A S owner | expectedVersion, counts, optional urgency and notes. Returns shelterRequest and reconciliations |
| GET /allocations | A | Allocation history |
| GET /allocations/recommendations/{id} | A S owner | Stock candidates per category, score, distance if known, explanation and suggested quantity |
| POST /allocations/review | A | shelterRequestId, itemType, collectionPointId, expectedVersion and dismiss boolean |
| POST /allocations/approve | A | shelterRequestId, collectionPointId, itemType, quantity. Creates reservation and task |
| POST /allocations/{id}/reject | A | Dismiss a stored proposal |
| GET /pickups | A V | Open and own assignments for volunteers |
| POST /pickups/{id}/claim | A V | expectedVersion. Volunteer identity checked |
| POST /pickups/{id}/collect | A V owner | expectedVersion. Claimed task only |
| POST /pickups/{id}/deliver | A V owner | Collected task only. Delivery becomes immutable |
| GET /reconciliations | A S owner | Reconciliation records |
| POST /reconciliations/{id}/release, /reallocate, /notify | A | Use targetShelterRequestId to transfer. Other actions need no fields |
| GET /notifications | All | Recipient-filtered notices |
| POST /notifications/{id}/read, /notifications/read-all | All | Acknowledge visible messages |
| GET /volunteers, /activity | A | Stored profiles or audit history. Dashboard also derives assignments from tasks |
| POST /demo/reset | None | Always refused |

Item types are blankets and jackets. Urgency is critical, high, medium or low. Counts are whole nonnegative numbers, positive for donations and approvals. Creation generally returns 201, other successes 200. Errors include 400 invalid data, 401 missing or invalid identity, 403 forbidden, 404 missing resource, 409 conflict and 503 unavailable storage. Refresh on conflict before retrying.

Example extraction body and suggested result

```json
{"text":"Urgently need 10 blankets tonight"}
```
```json
{"blanketsNeeded":10,"jacketsNeeded":0,"urgency":"critical","cues":["urgently","tonight"]}
```
