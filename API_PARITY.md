# Blanket Run — API Parity Matrix

**Frontend Client Path:** `src/lib/api.ts` (note: this repository is a root Vite app, not `frontend/src/services/api.ts`)  
**Local Dev API:** `server/index.mjs`  
**AWS Lambda Handler:** `backend/handler.py`

> **Verification Note:** All 24 routes are now defined across `src/lib/api.ts`, `server/index.mjs`, and `backend/handler.py`. Local Node.js routes are runtime-tested (see `TEST_REPORT.md`). Python Lambda routes are **statically audited only** because Python and AWS SAM CLI are not installed in this environment.

| Method | Route | Allowed Roles | Local (`server/index.mjs`) | AWS (`backend/handler.py`) | Frontend (`src/lib/api.ts`) | Key Error Codes |
|---|---|---|---|---|---|---|
| `GET` | `/api/health` | Public | Implemented | Implemented | `getHealth()` | `200` |
| `GET` | `/api/state` | Read | Implemented (hides `idempotencyKeys`) | Implemented | `getState()` | `200` |
| `GET` | `/api/overview` | Read | Implemented | Implemented | `getOverview()` | `200` |
| `GET` | `/api/collection-points` | Read | Implemented (with totals) | Implemented | `getCollectionPoints()` | `200` |
| `POST` | `/api/collection-points` | `admin` | Implemented + Idempotent | Implemented + DynamoDB Tx | `createCollectionPoint()` | `400`, `401`, `403` |
| `GET` | `/api/inventory` | Read | Implemented | Implemented | `getInventory()` | `200` |
| `POST` | `/api/inventory/adjust` | `admin` | Implemented + Idempotent + version/0 guard | Implemented + Conditional `>= 0` | `adjustInventory()` | `400`, `401`, `403`, `404`, `409` |
| `GET` | `/api/donations` | Read | Implemented | Implemented | `getDonations()` | `200` |
| `POST` | `/api/donations` | `admin`, `donor` | Implemented + Idempotent + updates inventory | Implemented + DynamoDB Tx updates inventory | `createDonation()` | `400`, `401`, `403`, `404` |
| `GET` | `/api/shelters` | Read | Implemented | Implemented | `getShelters()` | `200` |
| `POST` | `/api/shelters` | `admin`, `shelter` | Implemented + Idempotent | Implemented + DynamoDB Tx | `createShelterRequest()` | `400`, `401`, `403` |
| `PATCH` | `/api/shelters/{id}` | `admin`, `shelter` | Implemented + auto reconciliation | Implemented + DynamoDB Tx reconciliation | `updateShelterRequest()` | `401`, `403`, `404` |
| `GET` | `/api/allocations` | Read | Implemented | Implemented | `getAllocations()` | `200` |
| `GET` | `/api/allocations/recommendations/{requestId}` | Read | Implemented | Implemented | `getRecommendations()` | `200`, `404` |
| `POST` | `/api/allocations/approve` | `admin` | Implemented + Idempotent + rollback snapshot | Implemented + DynamoDB Tx (`availableQuantity >= :q`) | `approveAllocation()` | `400`, `401`, `403`, `404`, `409`, `500` |
| `POST` | `/api/allocations/{id}/reject` | `admin` | Implemented | Implemented + Conditional `proposed` | `rejectAllocation()` | `401`, `403`, `404`, `409` |
| `GET` | `/api/pickups` | Read | Implemented | Implemented | `getPickups()` | `200` |
| `POST` | `/api/pickups/{id}/claim` | `admin`, `volunteer` | Implemented + Idempotent + version lock | Implemented + Conditional `#s = :open` | `claimPickup()` | `401`, `403`, `404`, `409` |
| `POST` | `/api/pickups/{id}/collect` | `admin`, `volunteer` | Implemented | Implemented + Conditional `#s = :claimed` | `collectPickup()` | `401`, `403`, `404`, `409` |
| `POST` | `/api/pickups/{id}/deliver` | `admin`, `volunteer` | Implemented + Idempotent + immutable delivered | Implemented + DynamoDB Tx (`#s IN (claimed, collected)`) | `deliverPickup()` | `401`, `403`, `404`, `409` |
| `GET` | `/api/reconciliations` | Read | Implemented | Implemented | `getReconciliations()` | `200` |
| `POST` | `/api/reconciliations/{id}/release` | `admin` | Implemented (full task & inventory release) | Implemented (partial — task/inv trim follow-up noted) | `releaseReconciliation()` | `401`, `403`, `404`, `409` |
| `POST` | `/api/reconciliations/{id}/reallocate` | `admin` | Implemented (full task & inventory move) | Implemented (partial — source task trim follow-up noted) | `reallocateReconciliation()` | `400`, `401`, `403`, `404`, `409` |
| `POST` | `/api/reconciliations/{id}/notify` | `admin` | Implemented | Implemented | `notifyReconciliation()` | `401`, `403`, `404` |
| `GET` | `/api/volunteers` | Read | Implemented (with `activeTasksCount`) | Implemented | `getVolunteers()` | `200` |
| `GET` | `/api/activity` | Read | Implemented | Implemented | `getActivity()` | `200` |
| `POST` | `/api/notifications/read-all` | Read/User | Implemented | Stubbed (`200 ok`) | `markAllNotificationsRead()` | `200` |
| `POST` | `/api/notifications/{id}/read` | Read/User | Implemented | Stubbed (`200 ok`) | `markNotificationRead()` | `200` |
| `POST` | `/api/demo/reset` | `admin` (demo only) | Implemented | Disabled (`403`) in `AUTH_MODE=cognito` | `resetDemo()` | `403` |

## Known Parity Notes
1. `backend/handler.py` `GET /api/collection-points` and `GET /api/volunteers` return raw DynamoDB items without computed rollups (`totalAvailable`, `activeTasksCount`); the frontend currently computes depot rollups client-side in `CollectionPointsPage`.
2. `backend/handler.py` notification read endpoints return `{ ok: true }` without updating `NTF#` rows.
3. `backend/handler.py` reconciliation `release`/`reallocate` need full source-task trimming and `INV#` `reservedQuantity` updates added inside their `transact_write_items` list before production.
