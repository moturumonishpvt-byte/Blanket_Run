# Blanket Run architecture

```mermaid
flowchart LR
  UI[React on Amplify] -->|Sign in| C[Cognito]
  UI -->|Access token| G[HTTP API Gateway]
  C -->|Issuer and signing keys| G
  G --> L[Python Lambda]
  L -->|Versioned transactions| D[(DynamoDB)]
  L --> T[Local text assistant]
  T -->|Editable suggestion| L
```

Production uses ap-southeast-2, the existing blanket-run-prod stack and backend/template.yaml. The authenticated client calls role-scoped APIs. The admin aggregate uses paginated scans. Actor IDs partition the query cache and sign-out clears it. The separate loopback rehearsal uses a build-time identity adapter, temporary Moto storage and the same Python handler. Its assets must never be deployed.

## Records and transactions
DynamoDB PK prefixes separate collection points, inventory, donations, shelter requests, profiles, allocations, pickup tasks, reconciliations, notifications, audit events and replay keys. SK is META. PROFILE# uses the verified subject. Changing the profile affects future requests. Historical destinations stay intact.

A donation increases available stock. Approval checks current demand and inventory, then stores the allocation, linked receipt amounts and task in one transaction. Tracked receipts are assigned oldest first by depot and category. The allocated count includes delivered units. Outstanding reservation equals allocated minus delivered. Manual reductions mark tracked units adjusted out. Legacy and untracked stock has no invented donor history. This bookkeeping does not establish physical serial-number identity.

Only an open task can be claimed. A version condition prevents a second claimant from committing. Collection moves custody to the volunteer. Delivery moves units from reserved to delivered and updates the shelter, receipt and audit records. A reduction trims uncollected tasks only. A release restores available units and reduces attributed reservations. Transfers preserve receipt assignments without restoring stock. Ambiguous legacy links and multiple-depot transfers require operator review. Collected items need physical custody confirmation. No automatic return is recorded.

## Request intelligence
An English quantity grammar recognizes digits and single number words through twenty for blankets and jackets. A small multinomial naive Bayes classifier built from embedded urgency examples scores known words with additive smoothing. No external service receives the text. The classifier has no independent accuracy benchmark. Unknown inputs default to medium urgency when counts are clear. Check all suggestions, especially negatives and complex sentences. Only explicit submission creates a request. No model approves stock.

Admin requests sort by urgency and age. Depot scoring considers coverage, same district and optional coordinate-based straight-line distance. High and critical requests give coverage greater weight. Shortage excludes dismissed candidates. A dismissal applies to the current stock version. District bars use recorded shelter districts. Delivery completion is completed pickup runs divided by completed plus active runs. Canceled runs are excluded.

## Limits and release
Per-transaction limit is 100 actions including receipts, notices, audit and replay. Large operations fail before committing. A multi-scan overview is not a point-in-time database snapshot. Confirm identity, group isolation, expiry, concurrency, data migration and load on AWS. See FINAL_DEPLOYMENT_GUIDE.md before release.
