# Blanket Run — Winter Relief Intelligence Platform

> **Every Blanket. Tracked. Delivered.**

A humanitarian logistics platform built for tracking collection-point inventory, nearby shelter requirements, admin-approved smart allocations, conflict-safe volunteer pickup claims, and requirement change reconciliation.

> **DEMO Notice:** Seeded local development data represents fictional demonstration records labeled `DEMO`. Production deployments use AWS Cognito authentication and DynamoDB storage.

## Expanded release

Read [API contracts](API.md), [architecture](ARCHITECTURE.md), [verification](FINAL_TEST_REPORT.md) and the [fictional workflow screenshots](docs/screenshots/). The English request assistant is advisory. The shelter reviews its suggested fields before submitting. Use the Profile page to set an address and optional coordinates. New donations now have receipt-level reservation and delivery tracking.

## Local walkthrough

After setup run `npm.cmd run rehearse` on Windows. Open http://127.0.0.1:5178/login and follow DEMO_GUIDE.md. This is a temporary local simulation. Production uses Cognito.

## Current handoff

Start with [PROJECT_STATUS.md](PROJECT_STATUS.md), [FINAL_TEST_REPORT.md](FINAL_TEST_REPORT.md), [FINAL_DEPLOYMENT_GUIDE.md](FINAL_DEPLOYMENT_GUIDE.md) and [DEMO_GUIDE.md](DEMO_GUIDE.md). Earlier reports are historical. Production builds use .env.production. Run the Chrome test separately with Playwright installed.

## Architecture & Security

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide React, React Router, TanStack Query, Recharts, **AWS Amplify Auth**
- **Authentication:** **AWS Cognito User Pool** (no public self-sign-up, App Client without secret) + Cognito Groups (`Admins`, `Shelters`, `Volunteers`, `Donors`) + **API Gateway HTTP API JWT Authorizer** (`ap-southeast-2`)
- **AWS Backend:** Python Lambda (`backend/handler.py`) + DynamoDB single-table (`PAY_PER_REQUEST`, PITR enabled, TTL on `ttl`) using `TransactWriteItems` and `ConditionExpression` guards
- **Access Control:** Only `GET /api/health` is public. Every operational GET and mutation enforces verified JWT `sub` + `cognito:groups` claims, role checks, ownership scoping (donors/shelters/volunteers), and user/route-scoped idempotency keys.
- **Local Dev Fallback:** Zero-dependency Node.js API (`server/index.mjs`) for offline UI development.

## Environment Variables

Copy `.env.example` to `.env` and populate from your AWS SAM stack outputs:

```env
VITE_API_BASE_URL=https://YOUR_API_ID.execute-api.ap-southeast-2.amazonaws.com/api
VITE_COGNITO_USER_POOL_ID=ap-southeast-2_XXXXXXXXX
VITE_COGNITO_USER_POOL_CLIENT_ID=XXXXXXXXXXXXXXXXXXXXXXXXXX
VITE_AWS_REGION=ap-southeast-2
```

## Development & Verification

```bash
# Install frontend dependencies
npm install

# Typecheck & production build
npm run typecheck
npm run build

# Run Python Lambda + DynamoDB (moto) test suite (72 tests)
.venv\Scripts\python.exe -m pytest backend\tests\test_handler.py -v
```

## AWS Deployment (`ap-southeast-2`)

See [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) for full SAM validation, deployment, Cognito user provisioning, and rollback instructions.
