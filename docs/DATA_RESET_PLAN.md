# Data-reset plan — review before execution

**Status: procedure only. No reset was executed during this task.**

This document is a reviewable plan for a future clean operational database. It is
not permission to run SQL, a migration, a local reset helper, or a remote command.
Any destructive step requires written owner approval after the inventory and backup
have been reviewed.

## Observed disposable inventory

The following counts came from the read-only `release-local` audit after the full
synthetic readiness flow. Credentials, password hashes, invoice payloads, and local
database files were not printed or retained. These are not production counts.

| Table/state | Fresh local run | Upgraded local run |
|---|---:|---:|
| `users` | 3 | 3 |
| `user_shops` | 2 | 2 |
| `shops` | 7 | 8 |
| `settings` | 0 | 0 |
| `categories` | 11 | 11 |
| `products` | 0 | 0 |
| `lens_names` | 4 | 4 |
| `brand_logos` | 10 | 10 |
| `shop_logo_assets` | 3 | 3 |
| `customers` | 7 | 8 |
| `prescriptions` | 5 | 5 |
| `sales` | 46 | 47 |
| `sale_items` | 69 | 70 |
| `payments` | 15 | 16 |
| `invoice_counters` | 4 | 5 |
| `audit_log` | 303 | 303 |
| `login_attempts` | 6 | 6 |
| `sessions` | 22 | 22 |
| `customer_search_tokens` | 30 | 34 |
| `d1_migrations` | 8 | 8 |

The synthetic user breakdown in both runs was one active administrator, one active
shopkeeper, and one inactive shopkeeper. The upgraded run retained one historical
shop, customer, sale, item, payment, counter, and embedded invoice snapshot while
applying migration `0008_customer_search.sql`.

### Configuration and reconciliation observations

- The fresh run had four invoice counters; the upgraded run had five, including the
  retained legacy counter. Every observed `last_seq` was at least the maximum sale
  sequence for its shop and financial year.
- The read-only audit reported zero foreign-key violations and zero mismatches
  between `sales.paid_paise` and the append-only payment ledger.
- Shop assignments were present only for the synthetic assigned shopkeeper. Shop
  names, prefixes, active/archive states, and settings are configuration and must
  be reviewed rather than deleted blindly.
- The application has no server-side offline table. Offline drafts, billed-by
  identity caches, sale caches, and payment retry state live in browser storage;
  sale and payment UUIDs provide idempotency in `sales` and `payments`.

## Foreign-key dependencies and retention

The local audit found these dependency families:

| Dependent data | References | Reset implication |
|---|---|---|
| `user_shops`, `sessions` | `users` | Revoke sessions first; keep admins and users referenced by retained history. |
| `customers`, `prescriptions` | users/customers | Clear prescriptions before customers only when no sale retains the customer. |
| `invoice_counters` | shops | Never delete a counter while its shop or invoice history is retained. |
| `sales` | shops, customers, prescriptions, users | Sales are never deleted by normal application behavior. Retain or archive after owner/accounting approval. |
| `sale_items` | sales, categories, products | Clear only with their sales in an approved disposable reset; never cascade in production. |
| `payments` | sales, users | Append-only financial history; never delete a real payment as cleanup. |
| `audit_log` | shops, users | Retain security, financial, and configuration audit history unless an owner-approved retention policy says otherwise. |
| `customer_search_tokens` | customers | Rebuilt by customer writes/migration; do not delete independently from customer data. |
| `shops` | `shop_logo_assets` | Preserve assets referenced by retained snapshots; shop-logo assets are immutable. |

There are also JSON/text historical references that SQLite foreign-key checks do
not see: `sales.logo_ids`, `shop_snapshot`, `customer_snapshot`, category/lens
names in `sale_items`, and resolved logo data in cached invoices. These are why
the application removes unused catalog rows but hides bill-referenced rows.

## What a clean handover reset should preserve

Preserve, after the client's written review:

1. Migration history and schema. Never delete `d1_migrations` or edit an applied
   migration.
2. Two individually managed administrator accounts, including their existing
   password hashes. Do not print, copy, or replace those hashes during cleanup.
3. Approved shops, shop assignments, invoice settings, GST/UPI configuration,
   categories, lens names, and logo configuration needed on day one.
4. Any real invoice, payment, customer, prescription, audit, or logo asset the
   owner/accountant says must be retained.
5. Invoice counters at a value that cannot collide with any retained invoice.

Clear or revoke only after review:

- Synthetic customers, prescriptions, sales, sale items, and payments that are
  confirmed not to be real business data.
- Browser caches and pending offline drafts on managed devices after all pending
  retries have been resolved.
- Expired/login-attempt throttling rows and sessions. Revoking sessions is safer
  than retaining unknown device access; users must sign in again.
- Test-only users may be deactivated. Do not delete a user referenced by retained
  audit, sales, payments, customers, or prescriptions without a separately
  approved archival/anonymization policy.

Do not indiscriminately clear audit rows, settings, counters, shop-logo assets,
users, or all catalog rows. Do not reset a counter to zero while any invoice from
that shop and financial year remains. If all synthetic sales for a shop are truly
removed, record the pre-reset maximum and owner approval before choosing the next
counter value.

## Required review and local rehearsal

1. Run the read-only local inventory on a disposable database with
   `node scripts/audit-local-db.mjs`; keep output outside the repository.
2. Export a private backup/dump and verify it can be restored into a separate empty
   disposable database. Compare counts, foreign keys, invoice counters, snapshots,
   and money totals.
3. Mark every row/table as **retain**, **archive**, or **clear** in the inventory.
4. Obtain owner and accountant approval for the marked plan. No `--confirm`
   destructive flag is valid before that review.
5. Rehearse only against the disposable copy. Verify setup remains closed when an
   administrator remains, create one smoke invoice in isolation, and verify its
   counter, billed-by snapshot, payment ledger, audit actor, print/PDF, and offline
   cache behavior.
6. Preserve the backup and comparison report outside git. Delete temporary local
   databases and credentials after the rehearsal.

The existing local reset helpers are not a production procedure. In particular,
do not point them at a remote binding and do not use a reset helper to decide what
the client wants preserved.

## Future production cutover — owner-only instructions

Production cutover is a separate approved operation:

1. Freeze billing and confirm the exact Cloudflare account, Worker, D1 ID, branch,
   migration state, and maintenance window with the owner.
2. Create and checksum a private full backup. Restore it into an isolated empty
   recovery database and complete the comparison above.
3. Review this inventory and record the client's retain/archive/clear decisions.
4. Use an owner-approved, dependency-safe procedure against the confirmed target;
   never use a local `--local` helper as a substitute for production approval.
5. Keep administrators, required configuration, migration history, retained
   snapshots, and non-colliding invoice counters. Revoke sessions only as approved.
6. Run smoke login, shop selection, new sale, billed-by selection, payment,
   invoice print/share, backup export, and audit checks. Reconcile financial totals
   and counters with the accountant.
7. Record the go/no-go sign-off, support owner, backup checksum, and rollback/
   recovery decision before reopening billing.

**Owner sign-off required:** production reset approval, data-retention decision,
backup/restore approval, financial reconciliation, and final go-live decision.
