# Blanket Run deployment
The working folder is an extracted snapshot. Review the local diff against GitHub main ed891a8057b9a31353bae77d4f59b2db0a84c820, then compare with current main and CloudShell before publishing. Preserve newer changes. No push, account provisioning, deployment or live writes have been authorized.

## Reproduce locally in PowerShell
Use Node 24, Python 3.12, Chrome and SAM. The two virtual environments already exist on the audited machine. On a fresh checkout run the setup lines first.

```powershell
npm.cmd ci
python -m venv .venv
.venv\Scripts\python -m pip install -r backend/requirements-dev.txt playwright
python -m venv .venv-sam
.venv-sam\Scripts\python -m pip install aws-sam-cli
npm.cmd run typecheck
npm.cmd run build
node scripts/build-rehearsal.mjs
node --test tests/scenarios.test.mjs
.venv\Scripts\python -m pytest -v backend/tests tests/test_browser.py tests/test_rehearsal.py tests/test_acceptance.py
node scripts/verify-aws-e2e.mjs
$env:SAM_CLI_TELEMETRY='0'
$env:AWS_DEFAULT_REGION='ap-southeast-2'
Push-Location backend
..\.venv-sam\Scripts\sam validate --lint
..\.venv-sam\Scripts\sam build
Pop-Location
```

The Node scenarios use a temporary JSON store on port 8799. The browser test writes a temporary test build, intercepts all page requests, substitutes identity only, and invokes Lambda against Moto. Never publish its output. The normal dist build uses .env.production. Set these same public values in Amplify and check for overrides.

```dotenv
VITE_API_BASE_URL=https://73u6dvjwch.execute-api.ap-southeast-2.amazonaws.com/api
VITE_COGNITO_USER_POOL_ID=ap-southeast-2_d3E3lcMk3
VITE_COGNITO_USER_POOL_CLIENT_ID=60nnqkc2jhbf76bc9lf1bfs08
VITE_AWS_REGION=ap-southeast-2
```
Keep all credentials outside Vite and source control. Use explicit HTTPS origin without trailing slash. Amplify must rewrite SPA routes such as /app/donor to /index.html with HTTP 200, leaving static assets intact. Local development proxy port 8787 is for the separate Node backend.

## AWS CloudShell read-only checks
Use an authorized non-root role in the correct account. Select Sydney. Use a reviewed clean checkout and Python 3.12 in PATH for SAM, or use --use-container on a machine with Docker and the Lambda build image.

```bash
export AWS_DEFAULT_REGION=ap-southeast-2
STACK=blanket-run-prod
API=73u6dvjwch
aws sts get-caller-identity
aws cloudformation describe-stacks --stack-name "$STACK" --query 'Stacks[0].[StackStatus,Outputs,Parameters]'
FN=$(aws cloudformation describe-stack-resource --stack-name "$STACK" --logical-resource-id BlanketRunFunction --query StackResourceDetail.PhysicalResourceId --output text)
aws lambda get-function-configuration --function-name "$FN" --query '[Runtime,LastModified,CodeSha256]'
aws apigatewayv2 get-api --api-id "$API" --query CorsConfiguration
aws apigatewayv2 get-routes --api-id "$API" --query 'Items[].[RouteKey,AuthorizationType]'
aws dynamodb describe-table --table-name blanket-run-prod-table --query Table.TableStatus
aws cognito-idp list-groups --user-pool-id ap-southeast-2_d3E3lcMk3 --query 'Groups[].GroupName'
aws amplify list-apps --query 'apps[].[appId,defaultDomain]'
node scripts/verify-aws-e2e.mjs
```
Health GET and proxy OPTIONS should be NONE. ANY proxy must use JWT. Verify allowed origin, GET/POST/PATCH/OPTIONS, Authorization, Content-Type, Idempotency-Key and X-Idempotency-Key. Confirm the user pool and client IDs above. Record previous Lambda package, stack template and successful Amplify artifact before deployment. Check outstanding collected tasks and pending reconciliations for missing links or inconsistent quantities before rollout. Old collected tasks can still have approved allocations. Reconcile these with operators in a reviewed migration before delivery. The key scope changed, so stop submissions and finish in-flight retries before cutover.

## Only after explicit approval
Prefer an existing staging deployment first. From the reviewed repository root run in CloudShell with the variables above.

```bash
cd backend
sam validate --lint
sam build
sam deploy --stack-name "$STACK" --region ap-southeast-2 --capabilities CAPABILITY_IAM --resolve-s3 --confirm-changeset --parameter-overrides AllowedOrigins=https://blanket-run-8bvwmg.amplify.app
cd ..
npm ci
npm run build
(cd dist && zip -qr ../blanket-run-dist.zip .)
node scripts/verify-aws-e2e.mjs
```
Stop on unexpected table, pool or API replacement. SAM may provision packaging storage. Publish backend first because the client needs GET /notifications, GET/PATCH /profile and POST /shelters/extract. In Amplify Hosting select the verified app and branch. Save existing redirects and rewrites, then merge amplify-rewrites.json in Hosting > Rewrites and redirects above any catch-all 404. Preserve unrelated rules. Direct /login and /app routes currently return 404. The postbuild step also provides static directory entry points. Recheck direct visits and refreshes after publishing. Restore the prior rules on rollback. For manual hosting upload blanket-run-dist.zip with index.html at its root. For Git hosting use the reviewed commit and run the connected branch build only after publication approval. Check /login and deep links before demo.

## Accounts and verification
After separate approval, use Cognito console in the verified pool. Check existing test users first. If needed create dedicated controlled test mailboxes through Create user, use an automatically generated temporary password and send the invitation privately. Assign exactly one group per account, Admins, Donors, Shelters or Volunteers. Use a second volunteer and second shelter to check conflicts and privacy. Change the temporary password at first login. The current login UI handles new passwords but supports codes from an enrolled authenticator but lacks MFA enrollment and recovery screens. Keep required MFA enabled and finish that integration before using MFA-required accounts. Do not share credentials in chat.

Run the demo with separate profiles only after approvals for test records. The smoke script accepts optional ADMIN_JWT, DONOR_JWT, SHELTER_JWT and VOL_JWT as short-lived access tokens from a secure process environment. It performs reads and OPTIONS only. Omitted variables produce skips. Never save them in files. Verify 401 on expired tokens and 403 for unauthorized roles.

## Rollback
Stop writes. Use Amplify's prior successful build or archived ZIP. Redeploy the prior reviewed backend package with the same stack, origin and region after reviewing the change set. Let CloudFormation roll back failed changes. Inspect task, allocation and stock ledgers before resuming. Code rollback cannot undo transactions. Never reset data or overwrite completed deliveries. Any point-in-time restore requires separate approval and a new recovery table.
