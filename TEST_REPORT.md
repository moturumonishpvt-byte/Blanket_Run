# Blanket Run — Automated Test Report

**Test Runner:** Node.js v24.9.0 built-in test runner (`node --test tests/scenarios.test.mjs`)  
**Target Under Test:** Isolated local API server (`server/index.mjs` on port `8799` with temporary `STORE_PATH`, `AUTH_MODE=demo-header`, `ALLOW_TEST_FAULTS=true`)  
**Test Execution Date:** 2026-12-20

> **Honesty & Scope Statement:** These tests executed against the **Node.js local backend**, **NOT** AWS Lambda or DynamoDB. Python tests (`pytest`) were **NOT RUN** because no working Python interpreter is installed in this environment.

## Executed Scenario Results (`pass 8 / fail 0 / duration 816.54ms`)

| # | Scenario | Expected Result | Actual Result | Status |
|---|---|---|---|---|
| 1 | Two simultaneous volunteers claiming one task (`tsk-04`) | Exactly one `200`, one `409` (`TASK_ALREADY_CLAIMED`) | `200` + `409` (`TASK_ALREADY_CLAIMED`) | **PASS** (275.2ms) |
| 2 | Two simultaneous allocation attempts against insufficient stock (`cp-04`: 10 avail, 2×7 requested) | Exactly one `201`, one `409` (`INSUFFICIENT_STOCK`), remaining `availableQuantity === 3` | `201` + `409`, `availableQuantity === 3` | **PASS** (53.4ms) |
| 3 | Shelter requirement changing from 15 to 8 | Status becomes `reconciliation_needed`, `excessAllocation === 7`, `uncommittedExcess === 7` | Exact match | **PASS** (42.2ms) |
| 4 | Requirement changing after pickup (`tsk-05` in `collected` status) | Reconciliation created listing `tsk-05`; `tsk-05` remains `collected` | Exact match | **PASS** (23.4ms) |
| 5 | Requirement changing after completed delivery (`req-05`, `tsk-03`) | `blanketsDelivered` preserved (16), `uncommittedExcess === 0`, release fails `409 NO_UNCOMMITTED_EXCESS`, re-delivering `tsk-03` fails `409 ALREADY_DELIVERED` | Exact match | **PASS** (25.9ms) |
| 6 | Failed transaction rollback (`simulateFailure: true`) | Returns `500 TRANSACTION_ROLLED_BACK`; `availableQuantity`, `reservedQuantity`, and `blanketsAllocated` unchanged | Exact match | **PASS** (35.2ms) |
| 7 | Duplicate API request with same `Idempotency-Key` | Both return `201`; second carries `X-Idempotent-Replay: true`; same donation ID; inventory incremented once (+10) | Exact match | **PASS** (38.4ms) |
| 8 | Unauthorized role attempting admin operations | `volunteer` approve → `403`, `donor` adjust → `403`, `shelter` reset → `403`, unknown role → `401` | Exact match | **PASS** (18.0ms) |

## Checks NOT Executed in This Environment

- `pytest` against `backend/handler.py` (Python runtime unavailable — `py.exe` returned Windows error `0x80070003`).
- DynamoDB Local / AWS DynamoDB integration tests for `transact_write_items` and `ConditionExpression`.
- `sam validate` / `sam build` / `sam deploy` (AWS SAM CLI and AWS CLI not installed).
