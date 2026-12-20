# Blanket Run — AWS Validation Report (Phase 3)

**Target AWS Region:** `ap-south-1` (Mumbai)  
**Date:** 2026-12-20

## Validation Status Matrix

| Category | Status | Evidence |
|---|---|---|
| **Locally tested (Node.js API + Frontend)** | **DONE — PASS** | `npm run build` passed; `node --test tests/scenarios.test.mjs` passed 8/8. |
| **AWS Python handler & SAM template statically reviewed** | **DONE** | Two issues fixed in `backend/handler.py` (`adjust` dict cleanup + full `release` task/inventory transaction). |
| **Python syntax / `pytest` / `moto` tests** | **NOT RUN** | Python 3.12 & `pip` are not installed on this machine (`py.exe` stub failed with `0x80070003`). Test suite prepared at `backend/tests/test_handler.py`. |
| **AWS SAM validation (`sam validate` / `sam build`)** | **NOT RUN** | AWS SAM CLI is not installed. Config prepared at `backend/samconfig.toml`. |
| **Actually deployed to `ap-south-1`** | **NOT DEPLOYED** | AWS CLI missing, no credentials configured, and no explicit deployment authorization given. |
| **AWS live integration tested** | **NOT RUN** | Live verifier prepared at `scripts/verify-aws-e2e.mjs`. |

## 1. Environment Verification

| Tool | Status | Path / Version | Install Command (Windows PowerShell) |
|---|---|---|---|
| Python 3.12 | MISSING | `py.exe` stub broken (`0x80070003`) | `winget install -e --id Python.Python.3.12` |
| pip | MISSING | — | Bundled with Python 3.12 installer |
| AWS CLI | MISSING | — | `winget install -e --id Amazon.AWSCLI` |
| AWS SAM CLI | MISSING | — | `winget install -e --id Amazon.SAM-CLI` |
| Node.js | FOUND | `v24.9.0` (`C:\Program Files\nodejs\node.exe`) | Installed |
| npm | FOUND | `11.6.0` (`C:\Program Files\nodejs\npm.ps1`) | Installed |
| Docker | MISSING | Optional (only needed for DynamoDB Local / container builds) | `winget install -e --id Docker.DockerDesktop` |

## 2. Python Backend Hardening Completed in Phase 3

Inspected `backend/handler.py` and fixed:
1. **`POST /api/inventory/adjust`**: Cleaned up redundant `to_ddb_val` wrapper for `boto3.resource("dynamodb").Table.update_item` (which expects native Python values, unlike `dynamodb_client.transact_write_items`).
2. **`POST /api/reconciliations/{id}/release`**: Upgraded to trim affected non-delivered `TASK#` items and restore `INV#` `reservedQuantity` → `availableQuantity` inside the same DynamoDB `transact_write_items` call, while preserving `delivered` tasks untouched (`ConditionExpression: "#s <> :deliv"`).

## 3. AWS SAM Template Review (`backend/template.yaml`)

- **Runtime:** `python3.12` (supported in `ap-south-1`).
- **DynamoDB:** `BlanketRunTable` (`PAY_PER_REQUEST`, Point-in-Time Recovery enabled, TTL enabled on `ttl`).
- **IAM Least Privilege:** Scoped strictly to `!GetAtt BlanketRunTable.Arn` with only `GetItem`, `PutItem`, `UpdateItem`, `Query`, `Scan`, `ConditionCheckItem`, `TransactWriteItems`. No `DeleteItem`, no S3, no wildcards.
- **API Gateway:** `HttpApi` with parameterized `AllowedOrigins` and CORS headers including `Authorization`, `Idempotency-Key`, and `X-Idempotency-Key`.
- **CloudWatch Logs:** `BlanketRunLogGroup` with 14-day retention.
- **Authentication:** `AuthMode` defaults to `cognito` (fail-closed `401` if JWT claims are missing). **Note:** Cognito User Pool + JWT Authorizer resource should be attached to `BlanketRunApi` before live production traffic.
