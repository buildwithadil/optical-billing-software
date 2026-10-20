# Go-live checklist

Complete every owner item before accepting real billing. Mark **N/A** only with
the owner's written reason. Keep secrets, backup files, and account IDs private.

## Build and repository

- [ ] `npm run typecheck` passes on the release commit.
- [ ] `npm test` passes on the release commit.
- [ ] `npm run build` passes.
- [ ] `npx --no-install wrangler deploy --dry-run` passes.
- [ ] `.nvmrc`, `package-lock.json`, Dockerfile, README, and `.dev.vars.example`
      instructions are present and reproducible.
- [ ] `git status` contains no secrets, databases, generated PDFs, screenshots,
      traces, or unrelated local helper changes.

## Fresh and upgraded readiness

- [ ] Fresh disposable local D1 applies all migrations and completes setup.
- [ ] Upgraded disposable D1 preserves an existing user/data and applies the
      final migrations without reopening setup.
- [ ] API flow and route matrix pass for admin, assigned shopkeeper, unassigned
      shopkeeper, and unauthenticated requests.
- [ ] Browser assertions pass at 360, 768, and 1280 widths with zero runtime or
      console errors; no screenshot is required.
- [ ] Offline unpaid and paid retry flows preserve the same UUID and create only
      one sale/payment.
- [ ] Billed-by list is restricted to active identities eligible for the selected
      shop; selecting another person does not change the signed-in audit actor.
- [ ] Billed-by name remains unchanged after a user rename/deactivation, including
      invoice detail, print/PDF, share, cached, and offline rendering.
- [ ] Security, validation, search-scope, concurrency, boundary, and deletion
      checks pass.
- [ ] Category/lens/logo remove-or-hide behavior and audit entries pass.
- [ ] Old online, cached, and offline invoices retain their original snapshots.

## Production account and recovery

- [ ] Owner records Worker URL/name, Cloudflare account/plan, D1 ID, deployment
      owner, migration state, support contact, and private backup checksum.
- [ ] Login/password probes pass under the actual enforced plan CPU limit; PBKDF2
      remains 100,000 iterations.
- [ ] Peak-day representative load records request, CPU, D1 read/write, storage,
      error, and quota headroom with alerts below hard limits.
- [ ] Full SQL backup is restored into an empty isolated database. Counts, FKs,
      counters, snapshots, money totals, and sessions are compared; restored
      sessions are revoked and a smoke bill is created in isolation.
- [ ] `docs/DATA_RESET_PLAN.md` inventory and retention decisions are reviewed;
      no production reset is performed without written owner approval.
- [ ] Lost-admin recovery and SETUP_TOKEN rotation are privately rehearsed.

## Business acceptance

- [ ] Shop identity, address, GSTIN, invoice prefix/format, paper size, terms,
      tax-inclusive setting, UPI VPA/payee, and invoice accent are approved.
- [ ] Admin creates individual users and verifies shop assignments.
- [ ] Two administrators and the shared-device billed-by workflow are tested with
      individually managed accounts.
- [ ] Accountant approves tax rates, state split, discounts, rounding, refunds,
      cancellations, invoice numbering, and historical invoice behavior.
- [ ] UPI QR/payment settlement is verified in the real merchant app, including
      full, advance, balance, and refund scenarios.
- [ ] A4/5×7/thermal output is physically checked on every intended printer.
- [ ] Installed PWA/device upgrades, shared-device offline behavior, and phone
      share workflows are checked on real hardware.
- [ ] Client confirms which billed-by names/roles should appear on invoices and
      who may prepare bills for each shop.
- [ ] Owner and shopkeepers complete the handover/guide walkthrough.
- [ ] Daily cash, UPI, refund, cancellation, dues, delivery, and invoice-number
      reconciliation owner is named.

## Sign-off

| Role | Name | Date | Signature/approval |
|---|---|---|---|
| Owner/deployer | | | |
| Accountant/tax approver | | | |
| Operations lead | | | |
| Support/recovery owner | | | |
