# Verification report

## Local execution
Python 3.12.10, Node 24.19.0, npm, TypeScript, Vite, pytest, Moto, Playwright Chrome and SAM CLI. Baseline npm install used --no-audit --no-fund --package-lock=false to preserve the snapshot lockfile. This was not a vulnerability audit or a clean npm ci test.

| Check | Result |
|---|---|
| Baseline | Typecheck and build exited successfully, 57 Python and 8 Node scenarios passed. The former tsc --noEmit command pointed at an empty references project. |
| npm run typecheck | Passed after explicitly checking tsconfig.app.json and correcting a possibly undefined inventory selection. |
| npm run build | Passed. Verified 17 static HTML route copies and checked AWS configuration in the generated bundle. Main JS about 1.03 MB before gzip triggers a Vite warning. |
| node --test tests/scenarios.test.mjs | 8/8 passed including simultaneous claims and approvals, change after pickup, rollback and replay. This backend is separate from Lambda. |
| Python Lambda tests | 72/72 passed with mocked DynamoDB. New coverage includes full delivery, requirement revision, conflicts, notification ownership, linked transfers, role guards and integer validation. |
| Chrome integration | 3/3 passed. Combined run contained 72 Lambda tests plus three Chrome tests. Test-only identities replace Amplify Auth in a temporary build. Playwright routes page API calls to real Lambda code with Moto. No network-backed Cognito session. |
| SAM | validate --lint passed and build succeeded for Python 3.12. Packaged handler and source had identical hashes. No deployment. |

The browser registered 30 blankets, reserved and delivered 15, then approved a second 15 and reduced demand to 8. Final counters were 7 available, 8 reserved, 15 delivered. No page errors or unauthorized requests occurred. The browser test verifies the main flow and release. The second Chrome test uses a loopback server, tests 390px role screens, donor account switching, two volunteers claiming the same task, rejection and restoration, transfer of seven units and impact totals. Other negative cases use the API tests. The last packaging changes added static entries and clarified the Lambda header comment. No authenticated cloud workflow was run.

## Live read-only observations
- Amplify GET / returned 200. Its JavaScript contained all four supplied API and Cognito settings. Direct GET /login, /app, /app/donor, /app/shelter and /app/volunteer each returned **404**. The hosted artifact predates these local changes.
- API GET /api/health returned 200 with Cognito mode and blanket-run-prod-table. OPTIONS /api/state for GET and /api/donations for POST returned 204 for the Amplify origin. Allowed methods included GET, POST, PATCH and OPTIONS. Allowed headers included authorization, content-type and both idempotency headers. Observed MaxAge 300.
- GET /api/state returned 401 both without credentials and with an invalid bearer. No expired real token, admin data, group provisioning, live mutations, deployed Lambda diff or CloudFormation inspection. AWS CLI and dedicated authenticated sessions were unavailable. Optional role reads were skipped by the smoke script.
- Public GitHub main tree matched the initial project files after normalizing CRLF. This workspace lacks Git history. No push, resource creation, account changes, reset or deployment.

## Defects corrected locally
Non-admin state access, stale cache exposure, invalid depot defaults, misleading demo labels and donor totals, hardcoded coordinates, unguarded demand, inconsistent task and allocation statuses, delivery before collection, unscoped new notices, stock restoration during transit, stale versions, wrong source allocation selection, stale duplicate reconciliations, and incomplete hosting fallbacks. See PROJECT_STATUS.md for remaining concerns.

The interactive server loaded Admin Overview in Chrome. Verified production bundle contains the configured AWS API and excludes the demo picker. The temporary rehearsal bundle excludes the production API. The expanded release repeated public GET health 200, missing and invalid token 401, donations preflight 204, login and app 404. Authenticated checks skipped.

## Expanded handoff run
83 distinct tests passed, including 72 Lambda, 3 browser and 8 Node. The 20-blanket receipt and 10-blanket request test used an English urgency suggestion, a saved fictional shelter profile and two coordinate pairs. It verified the matching distance, approval, claim, collection, delivery, donor receipt, shelter fulfillment, inventory 10/0/10, impact 100% of one run and delivery audit entry. The posted screenshots are local fixtures. The two other scenarios cover 15 to 8 release and transfer. Production and rehearsal bundles passed isolation checks. SAM validated and built with the packaged handler matching the source. The production bundle still triggers a size warning. No live write, push, account change or deployment occurred.
