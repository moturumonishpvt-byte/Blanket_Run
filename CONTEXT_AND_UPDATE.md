# Blanket Run handoff
## Audit
ZIP workspace matches GitHub main ed891a8 (normalized blobs). No .git or organizer brief. Historical reports conflict. Baseline build and 8 Node tests passed. Live public checks passed. OPTIONS already public in SAM. Critical issues include admin-only state calls, stale counters, unsupported distance estimates and unsafe custody transitions. No cloud changes.

## Frontend
Added production settings, per-user queries and route guards, auth cache cleanup, stock selector defaults and honest distance display. Verify after Lambda changes. Production files remain local.

## Lambda
Changed backend/handler.py to version-check writes across stock, requests, linked allocations and tasks. Require collection, guard outstanding demand and scope notifications. Legacy ambiguous links and multi-depot transfers fail closed. Run Moto suite before release.

## Regression pass
63 Python checks passed including empty-table flow, recipient scoping, release and stale write rollback. Added mobile role filtering, truthful donor receipt totals, admin proposal rejection and read-only live smoke checks. Rebuild and check UI with isolated fixtures.

## Browser and packaging
Chrome ran the main workflow with test identity provider and actual Lambda on Moto. SAM installed in .venv-sam and validated and built locally. Matched MaxAge to live preflight, added stale loading check, linked transfer coverage and a second browser scenario. No live mutations.

## Hosting
Live direct GET /login, /app and three non-admin deep links returned 404. Added scoped Amplify rules and static postbuild route entries. Applying and verifying hosted fixes requires approval. 65 backend tests plus Chrome passed before packaging.

## Final local stage
58/100 initial, 77/100 final. See PROJECT_STATUS.md for weights, REQUIREMENTS_TRACEABILITY.md for provisional acceptance and FINAL_TEST_REPORT.md for observed results. The final added Lambda test exercised four jackets, actual coordinate distance and competing claims between read and commit. Final counts are 66 Lambda, 1 Chrome, 8 Node, all passed. Typecheck, production build with 17 route entries, SAM lint and SAM build passed. All writes were local. The live frontend has no new routes deployed. Live health 200, preflight 204 and invalid or absent JWT 401. No AWS account access or authenticated end-to-end verification.

### Files touched
- .env.production, .gitignore, package.json, README.md, amplify-rewrites.json, scripts/static-routes.mjs, scripts/verify-aws-e2e.mjs
- backend/handler.py, backend/template.yaml, backend/tests/test_handler.py, tests/test_browser.py
- src/App.tsx, src/main.tsx, src/types.ts, src/lib/api.ts, src/context/RoleContext.tsx, src/hooks/useAppData.ts, src/components/layout/AppShell.tsx
- src/pages/AllocationsPage.tsx, DonorDashboardPage.tsx, InventoryPage.tsx, LandingPage.tsx, ManagementPages.tsx, OverviewPage.tsx, PickupsPage.tsx, ReconciliationPage.tsx, ShelterDashboardPage.tsx, SheltersPage.tsx, VolunteerDashboardPage.tsx
- Six requested Markdown deliverables. Local ignored dependencies and builds include .venv, .venv-sam, node_modules, dist and backend/.aws-sam. blanket-run-dist.zip contains only the normal production frontend. blanket-run-source.zip excludes generated dependencies, caches and local runtime state.

### Next session
Start with FINAL_DEPLOYMENT_GUIDE.md. Compare latest remote and deployed stack before any release. Obtain approval for the backend, frontend and hosting rules, and separately for dedicated users and fictional records. Recheck deep links, login and sign-out, Cognito claims, notifications, stale sessions and the two-volunteer race. Follow DEMO_GUIDE.md. Keep legacy collected stock under human review. Do not push, deploy, create accounts or write to live data without approval.

## Interactive rehearsal
Added a loopback-only Chrome rehearsal using the same Lambda handler and temporary Moto records. Seven fictional identities, separate build, no Cognito changes. Added donation totals, fulfilled requests, pending deliveries and volunteer tab transitions. Verify desktop and mobile before handoff.

## Current release
Updated backend/handler.py and backend/tests/test_handler.py, verify-blanket-aws.py, src/lib/api.ts, src/types.ts, LoginPage, ManagementPages, AllocationsPage, VolunteerDashboardPage, AppShell, package.json and .gitignore. Added scripts/build-rehearsal.mjs, scripts/rehearsal-auth.mjs, scripts/rehearsal.py and tests/test_rehearsal.py. See DEMO_GUIDE.md for seven tab-local identities and temporary records. Match rejection and restoration are audited and versioned. The volunteer view includes claim history. Impact totals and notifications were exercised locally. 67 backend + 2 Chrome + 8 Node tests passed. Typecheck and production build passed. Hosting and real Cognito account access remain outstanding. Use the new blanket-run-web-source.zip and blanket-run-web-dist.zip. Older ZIPs are historical. Do not deploy rehearsal assets.

## Expanded handoff implementation
Added authenticated profile storage, read-only English request extraction with a local naive Bayes urgency suggestion and quantity grammar, versioned notification acknowledgments and transactional donation attribution. Legacy receipts remain unlinked. Next verify UI and ledger.

## Acceptance rehearsal
New 20-to-10 Chrome acceptance flow passed with eight fictional screenshots. Added district reporting, measured completion rate, urgency ordering, shortage displays, profile reuse, pickup timestamps, TOTP challenge form and duplicate retry handling. Final verification follows.

## Visual verification
Limited the shared demo badge to rehearsal. Disabled impact bar animation and added a rendered-bar assertion before screenshot capture. Public checks still return health 200, unauthorized state 401, preflight 204, login and app 404. No SDK credentials or authorized release.

## Latest expanded release
Use blanket-run-final-source.zip and blanket-run-final-dist.zip instead of prior archives. Updated backend/handler.py, backend/tests/test_handler.py, verify-blanket-aws.py, src/lib/api.ts, context/RoleContext.tsx, types.ts, components/ui/Feedback.tsx and the login, shelter, allocation, volunteer, management and donor pages. Added src/pages/ShelterProfile.tsx, tests/test_acceptance.py, docs/screenshots, API.md and ARCHITECTURE.md. Updated README and handoff reports. The interactive loopback server was refreshed after confirming its activity log was empty. On Windows start again with npm.cmd run rehearse. 83 tests passed. Public deep links remain 404. Next obtain approved IAM access and a separate go-ahead to publish. Compare handler fingerprints using verify-blanket-aws.py and follow FINAL_DEPLOYMENT_GUIDE.md. The new local workflows have no authenticated AWS acceptance result.
