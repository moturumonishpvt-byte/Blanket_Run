# Blanket Run — Production Readiness Audit Report

**Audit Date:** 2026-12-20  
**Scope:** Complete repository inspection (`src/`, `server/`, `backend/`, `tests/`)  
**Important Note:** Local Node.js tests **do not** prove AWS Lambda/DynamoDB runtime correctness. See `DEPLOYMENT_STATUS.md` and `TEST_REPORT.md` for exact tool limitations and unexecuted checks.

---

## Executive Summary

During Phase 2 inspection, several **critical gaps** were discovered in the Phase 1 prototype and remediated directly in code:

| Area | Phase 1 Finding | Status After Remediation |
|---|---|---|
| **Python AWS API Parity** | `backend/handler.py` only implemented 10 routes and `POST /api/donations` did not update inventory. | **Fixed in source** — all 24 routes implemented (see `API_PARITY.md`). Not yet runtime-tested in Python/AWS. |
| **DynamoDB Transactions** | Multi-record updates were non-transactional. | **Fixed in source** — `transact_write_items` + `ConditionExpression` guards added for donations, approvals, deliveries, and reconciliations. |
| **Server-Side Authorization** | No role checks enforced on admin routes in either backend. | **Fixed in source** — `requireRole()` / `require_role()` enforced; returns `401`/`403`. Production Lambda defaults to fail-closed `AUTH_MODE=cognito`. |
| **Idempotency** | Duplicate `POST` requests could double-increment inventory or duplicate tasks. | **Fixed in source** — `Idempotency-Key` / `X-Idempotency-Key` persisted in local store and DynamoDB `IDEM#<key>` (with TTL). |
| **Concurrency & Negative Stock** | Local server lacked an explicit request mutex; `approveAllocation` had no rollback snapshot. | **Fixed & tested** — `withStoreLock()` + rollback snapshot added in `server/index.mjs`; verified by `tests/scenarios.test.mjs`. |
| **CORS & IAM Hygiene** | Wildcard `'*'` CORS and overly broad `DynamoDBCrudPolicy`. | **Fixed in source** — parameterized `ALLOWED_ORIGINS` and explicit least-privilege IAM actions (no `DeleteItem`, no S3). |

---

## 1. Core Domain Verification

The repository correctly handles the Blanket Run problem statements:
- **Collection-point inventory**: Separates `availableQuantity`, `reservedQuantity`, and `deliveredQuantity`. Inventory cannot drop below `0` (`409 INSUFFICIENT_STOCK`).
- **Shelter requirements**: Tracks blankets/jackets needed, allocated, and delivered alongside urgency levels (`critical`, `high`, `medium`, `low`).
- **Volunteer pickup claims**: Version-checked optimistic locking returns `409 TASK_ALREADY_CLAIMED` on concurrent or duplicate claims.
- **Shelter requirement changes during active deliveries**: Reducing demand below allocated quantity flags `reconciliation_needed`, records `excessAllocation` and `uncommittedExcess`, and links in-flight tasks without cancelling them.
- **Completed deliveries**: Immutable once marked `delivered`; repeat delivery calls return `409 ALREADY_DELIVERED`, and release attempts on delivered-only excess return `409 NO_UNCOMMITTED_EXCESS`.

---

## 2. Security Audit

| Control | Current State | Production Readiness |
|---|---|---|
| **Authentication** | Frontend role switcher (`RoleContext`) sends `X-Actor-Role` / `X-Actor-Name` for **demo testing only**. It is **NOT authentication** and must NEVER be treated as production security. | **Requires AWS Cognito JWT Authorizer** on API Gateway before production launch (`AUTH_MODE=cognito` is fail-closed by default in `backend/template.yaml`). |
| **Role-Based Authorization** | Server-side guards block non-admin calls to `/api/allocations/approve`, `/api/inventory/adjust`, `/api/collection-points` (POST), `/api/reconciliations/*`, and `/api/demo/reset` (`403 FORBIDDEN_ROLE`). | Enforced in code; verified via Scenario Test #8 against local server. |
| **Input Validation** | Strict JSON object parsing, body size cap (256 KB on Node), item type/role/urgency allow-lists, positive quantity checks, integer coercion. | Good baseline; recommend adding Pydantic v2 / Zod schemas for stricter nested validation in v2. |
| **Injection Risks** | No SQL, no shell execution, no `eval`. DynamoDB uses parameterized `ExpressionAttributeValues` / `ExpressionAttributeNames`. | Low risk. |
| **Secrets Handling** | No hardcoded API keys, tokens, or AWS credentials found in repository. | Clean. |
| **CORS** | Parameterized via `ALLOWED_ORIGINS` (defaults to localhost in local server and `https://app.blanketrun.example` in `template.yaml`). | Ready; update `AllowedOrigins` parameter at deploy time. |
| **Sensitive Data Exposure** | Seed data uses fictional DEMO records only. Local store strips internal `idempotencyKeys` from `GET /api/state`. | Demo-safe; do not load real PII without encryption/access controls. |
| **Audit Logging** | Immutable append-only activity records (`activityLog` / `ACT#<iso>#<id>`) written transactionally on mutations. | Good; CloudWatch LogGroup configured with 14-day retention in SAM template. |

---

## 3. Remaining Production Blockers (Before Real Users)

1. **No Python / AWS / SAM CLI validation performed in this environment** — `backend/handler.py` and `backend/template.yaml` have been statically audited and upgraded, but must be validated with `sam validate`, `pytest` (with `moto`/DynamoDB Local), and deployed to an AWS staging account.
2. **Attach a real API Gateway Cognito JWT Authorizer** — `backend/template.yaml` defaults to `AUTH_MODE=cognito` (fail-closed `401` without verified JWT claims), so mutating routes will reject requests until Cognito is wired.
3. **Replace DynamoDB `scan_prefix` calls with GSIs** — Single-table `scan()` with `FilterExpression` works for small pilot datasets but should move to `Query` on a `GSI1PK`/`GSI1SK` (entity type index) for scale.
4. **Full reconciliation stock-release parity in Python Lambda** — `backend/handler.py`'s `release` and `reallocate` handlers currently resolve the reconciliation record and create replacement allocations/tasks transactionally, but do not yet iterate/trim all affected `TASK#` items and restore `INV#` `reservedQuantity` inside the same transaction (unlike `server/index.mjs`). Complete and test this with DynamoDB Local before production.
