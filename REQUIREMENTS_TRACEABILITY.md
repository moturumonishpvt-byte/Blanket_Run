# Provisional requirements traceability
No organizer problem statement, rules, or submission checklist was present. The handoff and README define this provisional scope. Lambda references below mean backend/handler.py. Python tests are in backend/tests/test_handler.py. Browser means tests/test_browser.py. None of the authenticated rows is verified on AWS.

| Handoff requirement | Implementation | Evidence | Result |
|---|---|---|---|
| Landing, routing and access | src/App.tsx, src/pages/LandingPage.tsx, LoginPage.tsx, src/context/RoleContext.tsx, src/lib/auth.ts | Browser route visits with test identities, public HTTP checks | Local role flow passed. Hosted deep links fail. Real sign-in pending |
| A. Register, recommend, approve, collect, deliver | src/pages/ManagementPages.tsx, DonorDashboardPage.tsx, ShelterDashboardPage.tsx, AllocationsPage.tsx, VolunteerDashboardPage.tsx, Lambda | test_four_roles_delivery_and_impact, browser | Passed locally for blankets and jackets via test_jackets_and_interleaved_claims. Jacket UI path needs separate rehearsal |
| Human decision and stock adjustment | InventoryPage.tsx, AllocationsPage.tsx, Lambda | test_recommendation_decision_preserves_stock, test_proposal_rejection_and_token_type, test_inventory_cannot_go_negative_409 | Local API passed. Stored proposals plus reversible match decisions in test_rehearsal.py |
| B. Reduce 15 to 8 without changing completed deliveries | ReconciliationPage.tsx, Lambda revise and request_status | test_release_ledger_and_recipient, test_in_transit_never_restored, test_newer_requirement_invalidates_old_release, browser | Passed locally. No automatic returns |
| C. One claimant | PickupsPage.tsx, VolunteerDashboardPage.tsx, Lambda | test_concurrent_claim_conflict_409, tests/scenarios.test.mjs scenario 1, test_version_conflict_rolls_back | Deterministically interleaved Lambda claims and simultaneous Node test passed. Live race pending |
| D. Insufficient stock and demand ceiling | Lambda allocation approval | test_allocation_insufficient_stock_409, relief fixture | Passed locally, no partial reservation |
| E. Atomic reallocation | Lambda reconciliation transaction | test_reallocate_linked_with_target_guard, test_reallocate_updates_all_records_atomically, rollback tests | Passed locally. Single source depot per transfer |
| F. Duplicate submissions | src/lib/api.ts, Lambda scoped_idem_key and commit | donation replay, user isolation, method and route scope, delivery and transfer replay | Passed for tested keys. A new click creates a new key |
| G. Authorization and isolation | backend/template.yaml, Lambda resolve_actor, src/hooks/useAppData.ts, AppShell.tsx | role matrix, impersonation, owner and token tests, browser request log | Local passed. Public missing and invalid bearer rejected. Expiry pending |
| H. Notices, history and impact | Lambda visible, alert, compute_overview, ActivityPage.tsx, OverviewPage.tsx, ManagementPages.tsx | test_notifications_read_and_read_all_persist, recipient and impact tests, browser | Local passed. Legacy broadcasts have shared read state |
| Deployment, rollback and demo | backend/samconfig.toml, backend/template.yaml, .env.production, amplify-rewrites.json, scripts/verify-aws-e2e.mjs | FINAL_TEST_REPORT.md, FINAL_DEPLOYMENT_GUIDE.md, DEMO_GUIDE.md | Local package prepared. No cloud changes |

## Expanded scope

| Requirement | Code and proof | State |
|---|---|---|
| Profile ownership and reuse | ShelterProfile.tsx, Lambda PROFILE#, test_profile_scope_and_replay | Local pass |
| Text to draft, urgency, shortage | extract_request, ShelterDashboardPage.tsx, AllocationsPage.tsx, test_assistant_read_only_and_ambiguity | English input, reviewed suggestions |
| Individual receipt status | assign_receipts, update_receipts, DonorDashboardPage.tsx, test_fifo_and_release and test_receipt_transfer_delivery | New tracked receipts only |
| 20 blankets to 10 delivered | tests/test_acceptance.py, docs/screenshots | Local browser pass |
| District delivery, completion, pending | ManagementPages.tsx, test_acceptance.py | Local pass |
| Session and duplicate submission | RoleContext.tsx, api.ts, test_expiry_and_notification_replay | Scoped replay verified locally. Live sign-in pending |
| Release | FINAL_DEPLOYMENT_GUIDE.md, verify-blanket-aws.py | IAM access and approval required |
