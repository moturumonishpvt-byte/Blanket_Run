# Blanket Run — AWS Deployment Status

**Overall Status:** **NOT DEPLOYED** (Local build & API verified; AWS deployment not performed)

## Environment Tool Check

| Tool | Detected Status | Notes |
|---|---|---|
| `node` | Installed (`v24.9.0`) | Used for Vite build, local API, and 8 scenario tests. |
| `python` / `python3` | **Not installed** | `py.exe` WindowsApps stub failed (`0x80070003`). |
| `sam` (AWS SAM CLI) | **Not installed** | `sam validate` and `sam build` could **not** be run. |
| `aws` (AWS CLI) | **Not installed** | No AWS credentials or deployment executed. |

## SAM Template Audit (`backend/template.yaml`)

Statically reviewed and hardened:
- **Runtime:** `python3.12`, 256 MB memory, 15 s timeout.
- **DynamoDB (`BlanketRunTable`):** `PAY_PER_REQUEST`, `PointInTimeRecoveryEnabled: true`, TTL enabled on attribute `ttl` (for `IDEM#<key>` cleanup).
- **IAM Least Privilege:** Replaced broad `DynamoDBCrudPolicy` with explicit actions scoped to `!GetAtt BlanketRunTable.Arn`:
  - `dynamodb:GetItem`, `PutItem`, `UpdateItem`, `Query`, `Scan`, `ConditionCheckItem`, `TransactWriteItems`
  - No `DeleteItem`, no S3 permissions, no wildcard `*` resources.
- **API Gateway (`BlanketRunApi`):** HTTP API with CORS origins parameterized via `AllowedOrigins` and headers including `Idempotency-Key` / `X-Idempotency-Key`.
- **CloudWatch Logs:** Explicit `BlanketRunLogGroup` with `RetentionInDays: 14`.
- **Auth Mode:** Parameter `AuthMode` defaults to `cognito` (fail-closed in `backend/handler.py`).

## Required Steps Before Production Deployment

1. Install AWS CLI, AWS SAM CLI, and Python 3.12.
2. Add an Amazon Cognito User Pool + JWT Authorizer resource to `backend/template.yaml` and attach it to `BlanketRunApi` routes.
3. Run:
   ```bash
   cd backend
   sam validate --lint
   sam build
   sam deploy --guided --parameter-overrides AuthMode=cognito AllowedOrigins=https://your-production-domain
   ```
4. Set `VITE_API_BASE_URL` in your frontend build environment to the stack's `ApiEndpoint` output.
5. Run automated concurrency/transaction tests against the deployed staging endpoint or DynamoDB Local before enabling real traffic.
