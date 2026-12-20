# Acceptance walkthrough for the expanded handoff

Use the local login page below. Admin creates TEST Snow, 1 Test Rd, Central, 51.5 and -0.1. Donor A registers 20 blankets. Shelter A opens Profile and saves TEST Pine, 2 Test Rd, Central, contact TEST Lead, 51.51 and -0.1. Submit Requirement opens a prefilled form. Enter “Urgently need 10 blankets tonight” and choose Suggest fields. Review critical urgency, 10 blankets and zero jackets before submitting. Admin selects Pine and approves 10. Volunteer A claims, collects and delivers. Refresh the donor, shelter and admin pages. Expect 10 available, none reserved, 10 delivered, a fulfilled shelter request, a receipt with 10 delivered and one completed run. The donor receipt still has 10 unassigned units. Review Activity and Impact.

To reproduce screenshots run `node scripts/build-rehearsal.mjs`, then in PowerShell set `$env:CAPTURE_DEMO='1'` and run `.venv\Scripts\python -m pytest tests/test_acceptance.py -q`. This uses an independent temporary server and writes eight images to docs/screenshots. The alternative scenario below starts with an empty store.

# Interactive local app
On this Windows machine open http://127.0.0.1:5178/login while the server runs. Restart from the project folder with `npm.cmd run rehearse`. For a fresh installation follow the environment setup in FINAL_DEPLOYMENT_GUIDE.md. On macOS/Linux run `node scripts/build-rehearsal.mjs` then `.venv/bin/python -m scripts.rehearsal`.

This is an isolated simulation. It runs the actual Lambda handler with Moto in memory and fictional identities. Never enter personal data. The rehearsal is accessible only on this computer and anyone with local access can select a demo identity. No AWS login occurs. Close with Ctrl+C to clear the temporary database. Never upload .rehearsal. Deploy only the normal dist frontend with the matching Lambda.

1. Choose Admin and add TEST Snow in Collection Points. Use 1 Test Rd and North.
2. In a fresh tab at the same login URL select Donor A. Register 30 blankets. Sign out and check Donor B sees no receipts.
3. Select Shelter A. Submit TEST Pine at 2 Test Rd, North, 15 blankets, 0 jackets. Select Shelter B in a separate tab and add TEST Elm for 7 blankets, 0 jackets.
4. Admin opens Allocations and selects Pine. Reject match, verify no stock movement, restore it and approve 15. Rejections apply to the current inventory version. A stock change makes the match eligible again.
5. Load both volunteer accounts in separate tabs. Claim the same open pickup. The second claim should conflict or disappear after refresh.
6. Before collection, Shelter A edits Pine to 8. Refresh the admin Reconciliation page, choose Elm and reallocate 7. The original volunteer refreshes My Claimed Tasks, checks 8 units and confirms collection and delivery. Check the notification bell and Activity Log.
7. Impact should show 1 donation, 30 units donated, 8 delivered, 1 fulfilled request and 1 pending delivery. Inventory should show 15 available and 7 reserved. Complete Elm to reach 15 delivered and zero reserved.

# Fictional relief demonstration
Local proof from PowerShell is `.venv\Scripts\python -m pytest -v tests/test_browser.py`. It launches headless Chrome, uses temporary storage and needs no AWS account. Use FINAL_DEPLOYMENT_GUIDE.md for setup. These numbers represent test data only.

## Manual rehearsal after deployment and write approval
Use isolated browser profiles and the dedicated accounts in the deployment guide. Use a fresh run suffix on each TEST name. Record starting totals and compare changes, especially if other records exist. Allow a 15-second refresh or reload after another user acts.

1. Admin signs in. Under Collection Points choose Add Collection Point. Create TEST Snow, 1 Test Rd, North. Check both inventory rows start at zero.
2. Donor selects TEST Snow, blankets, 30, notes TEST run. Submit once. Confirm one receipt. Admin checks 30 available and 0 reserved.
3. Shelter submits TEST Pine, 2 Test Rd, North, 15 blankets, **0 jackets**, critical. Check only that account sees the request.
4. Admin selects TEST Pine in Allocations. Inspect coverage and district. Distance is unknown without coordinates. Choose TEST Snow and Approve & Reserve 15. Check 15 available, 15 reserved and one open pickup.
5. Have two volunteers open Available before either clicks. Click Claim Pickup from both. Exactly one should win. A stale claim should return 409, or the task may already have disappeared on refresh. The loser must never see the winner's personal task.
6. Winner opens My Claimed Tasks, confirms collection, then confirms delivery and checks Task History. Shelter verifies 15 delivered. Admin verifies 15 available, 0 reserved, 15 delivered, one completed run and corresponding Activity Log entries.
7. Create a **second** request TEST Cedar, 3 Test Rd, North, 15 blankets and 0 jackets. Approve the remaining 15. Claim but do not collect. Shelter edits Cedar to 8. Check 7 excess and pending review. Admin opens Reconciliation, notifies the assigned volunteer and releases 7. Check 7 available, 8 reserved, 15 delivered, Cedar task quantity 8 and Pine unchanged. Volunteer refreshes before loading and checks the notification bell.
8. Alternative on a fresh run at step 7, create TEST Elm with 7 outstanding blankets. Reallocate to Elm instead of releasing. Expect 0 available, 15 reserved split 8 and 7, a new Elm pickup and the original completed Pine delivery.
9. Sign out in each profile, revisit /app and check login. Verify a different account sees no previous user's data. Record only role, result, status and fictional labels.

Do not reverse delivery to show reconciliation. For collected stock, pause and confirm custody with dispatch. No automatic depot return is appropriate. Use the local negative tests for unsafe inputs and rollback.
