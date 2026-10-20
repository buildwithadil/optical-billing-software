# Optical shop billing handover

## What this system does

This app records customers, prescriptions, catalog choices, sales, payments,
invoices, reports, and audit history for an optical shop. It supports multiple
shops, admin/shopkeeper roles, GST-inclusive or exclusive pricing, UPI QR data,
brand logos, and offline draft/retry behavior.

## Owner responsibilities

- Keep the Cloudflare account, Worker, D1 database, domain, billing plan, and
  backup credentials under the owner's control.
- Create individual admin/shopkeeper accounts; never share a login.
- Assign each shopkeeper only the shops they need and review assignments monthly.
- Export business data and perform the private full-backup/restore rehearsal
  described in `docs/PRODUCTION_READINESS.md`.
- Verify invoice prefix/counters, GST details, UPI VPA/payee, tax policy, refunds,
  and physical paper output with the accountant before go-live.
- Own SETUP_TOKEN rotation and lost-admin recovery. Do not use local reset scripts
  or ad-hoc production SQL without an approved private runbook.

## Deployment ownership

Record these privately before handover; do not put secrets in git:

| Item | Owner value |
|---|---|
| Cloudflare account/team | __________________ |
| Worker name and URL | __________________ |
| D1 database name/ID | __________________ |
| Production migration state | __________________ |
| Backup location/checksum | __________________ |
| Support contact | __________________ |
| Recovery approver | __________________ |
| Accountant/tax approver | __________________ |

## Release boundary

The local test suite proves application behavior on disposable databases. It does
not prove Cloudflare Free CPU/quota headroom, UPI settlement, physical printing,
device upgrades, or production restoration. Those remain explicit owner gates in
`docs/GO_LIVE_CHECKLIST.md`.

## Safe operating rules

1. Use the app's UI for catalog, shop, user, sale, payment, and invoice actions.
2. Never delete or edit old invoice snapshots to correct a current catalog name.
3. If a catalog/logo item was used on a bill, Remove hides it; old bills retain
   their stored name/logo. Unused items can be permanently removed by an admin.
4. Retry a failed sale/payment using the same app flow; do not create a second
   manual invoice while an offline retry is pending.
5. Reconcile cash, UPI, refunds, cancellations, dues, and invoice numbering daily.
6. If the service reports a platform quota or network failure, stop repeated
   retries, preserve any offline draft, record the time, and contact the owner.

## Handover acceptance

- [ ] Owner has signed `GO_LIVE_CHECKLIST.md`.
- [ ] Admin and shopkeeper training completed with individual accounts.
- [ ] Backup restore rehearsal completed privately.
- [ ] Daily reconciliation owner and escalation path documented privately.
- [ ] UPI, printer, paper format, tax, and invoice numbering approved.
