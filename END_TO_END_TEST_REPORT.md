# Blanket Run — End-to-End Test Report (Phase 3)

**Date:** 2026-12-20  
**Region:** `ap-south-1` (target)

## Test Scope Separation

| Verification Layer | Status | Details |
|---|---|---|
| **Local Node.js API & Scenarios** | **PASS (8/8)** | `node --test tests/scenarios.test.mjs` — completed in 816.54 ms (see Phase 2 `TEST_REPORT.md`). |
| **Frontend Production Build** | **PASS** | `npm run build` (`tsc -b && vite build`) — 0 TypeScript errors. |
| **Python Handler Unit/Moto Tests** | **NOT RUN** | Written at `backend/tests/test_handler.py`; blocked because Python 3.12 is not installed. |
| **AWS Live E2E (`ap-south-1`)** | **NOT RUN** | Script prepared at `scripts/verify-aws-e2e.mjs`; blocked because stack is not yet deployed. |

## 9-Step Live AWS Verification Checklist (To Run After Authorized Deployment)

| # | Flow | Local API Result | AWS Live (`ap-south-1`) Result |
|---|---|---|---|
| 1 | `GET /api/health` | **PASS** (`200 ok: true`) | Pending deployment |
| 2 | `GET /api/inventory` | **PASS** (`200`) | Pending deployment |
| 3 | `POST /api/shelters` | **PASS** (`201`) | Pending deployment |
| 4 | `POST /api/allocations/approve` | **PASS** (`201` / `409 INSUFFICIENT_STOCK`) | Pending deployment |
| 5 | Simultaneous `POST /api/pickups/{id}/claim` | **PASS** (`200` + `409 TASK_ALREADY_CLAIMED`) | Pending deployment |
| 6 | `PATCH /api/shelters/{id}` (15 → 8) | **PASS** (`200`, flags 7 excess) | Pending deployment |
| 7 | `POST /api/reconciliations/{id}/release` | **PASS** (`200` / `409 NO_UNCOMMITTED_EXCESS`) | Pending deployment |
| 8 | `POST /api/pickups/{id}/deliver` | **PASS** (`200` / `409 ALREADY_DELIVERED`) | Pending deployment |
| 9 | `GET /api/activity` | **PASS** (`200`, immutable entries) | Pending deployment |

## How to Run Live Verification After Deployment

```powershell
$env:API_BASE_URL = "https://<api-id>.execute-api.ap-south-1.amazonaws.com/api"
$env:ADMIN_JWT    = "<cognito-admin-id-token>"
$env:VOL_JWT      = "<cognito-volunteer-id-token>"
node scripts/verify-aws-e2e.mjs
```
