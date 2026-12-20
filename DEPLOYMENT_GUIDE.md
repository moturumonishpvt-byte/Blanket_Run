# Blanket Run — AWS Deployment Guide (`ap-southeast-2`)

> **Safety Notice:** Do NOT commit AWS credentials, access keys, `.env` files, or JWT tokens to git. This guide creates AWS resources only when you explicitly run `sam deploy` with your own authorized AWS account.

## 1. Prerequisites

Ensure the following tools are installed on your machine:
- Python 3.12+
- AWS CLI (`winget install -e --id Amazon.AWSCLI`)
- AWS SAM CLI (`winget install -e --id Amazon.SAM-CLI`)
- Node.js 20+ & npm

Configure AWS credentials for `ap-southeast-2` (prefer IAM Identity Center / SSO):

```powershell
aws configure sso
# or:
aws configure
# Default region name: ap-southeast-2
```

## 2. Run Python Validation & Tests (57 tests)

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements-dev.txt
python -m py_compile backend\handler.py
pytest backend\tests\test_handler.py -v
```

## 3. Validate & Build SAM Stack

```powershell
cd backend
sam validate --lint
sam build
```

Review `backend/samconfig.toml`:
- `stack_name = "blanket-run-prod"`
- `region = "ap-southeast-2"`
- `confirm_changeset = true`

## 4. Deploy to AWS (`ap-southeast-2`)

Replace `https://YOUR_ACTUAL_FRONTEND_DOMAIN` with your real frontend origin:

```powershell
cd backend
sam deploy --parameter-overrides "AllowedOrigins=https://YOUR_ACTUAL_FRONTEND_DOMAIN"
```

Confirm the CloudFormation changeset before proceeding.

## 5. Provision Cognito Users & Groups

Public self-sign-up is disabled (`AllowAdminCreateUserOnly: true`). After deployment, create users and assign them to one of the four groups (`Admins`, `Shelters`, `Volunteers`, `Donors`):

```powershell
aws cognito-idp admin-create-user --region ap-southeast-2 --user-pool-id <USER_POOL_ID> --username admin@example.org
aws cognito-idp admin-add-user-to-group --region ap-southeast-2 --user-pool-id <USER_POOL_ID> --username admin@example.org --group-name Admins
```

## 6. Environment Variable Guide

| Variable | Where | Source |
|---|---|---|
| `VITE_API_BASE_URL` | Frontend `.env` | Stack output `ApiEndpoint` + `/api` |
| `VITE_COGNITO_USER_POOL_ID` | Frontend `.env` | Stack output `UserPoolId` |
| `VITE_COGNITO_USER_POOL_CLIENT_ID` | Frontend `.env` | Stack output `UserPoolClientId` |
| `VITE_AWS_REGION` | Frontend `.env` | `ap-southeast-2` |
| `TABLE_NAME` | Lambda (auto-set) | Stack output `TableName` |
| `AUTH_MODE` | Lambda (hardcoded) | `cognito` (fail-closed) |
| `ALLOWED_ORIGINS` | Lambda (SAM param) | Real frontend origin(s) |

## 7. Rollback Instructions

```powershell
aws cloudformation describe-stack-events --stack-name blanket-run-prod --region ap-southeast-2 --max-items 20

# Re-deploy previous known-good commit:
git checkout <previous-known-good-commit>
cd backend
sam build
sam deploy --parameter-overrides "AllowedOrigins=https://YOUR_ACTUAL_FRONTEND_DOMAIN"
```
