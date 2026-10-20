# Shopkeeper guide

## Start of day

1. Open the app and sign in with your own account.
2. Confirm the correct shop is selected and the online/offline indicator is
   understood before creating a bill.
3. Check that customer search, catalog choices, UPI details, and printer/paper
   setup are available. Report incorrect shop settings to the admin; do not edit
   admin-only settings.

## Customer and prescription

1. Search by name or phone before creating a duplicate customer.
2. Check the existing customer details and select the correct prescription, or
   add a new one with the customer's permission.
3. Confirm right/left values, PD, purpose, doctor, and notes before saving.

## Create and settle a sale

1. Add the frame/lens/service lines, quantities, discount, and delivery date.
2. Confirm the displayed total, GST treatment, customer, shop, and item names.
3. On a shared device, choose the correct person in **Billed by**. This changes
   the printed attribution only; it does not change who is signed in or who is
   recorded in the audit history. Confirm the selection before saving.
4. Record cash or UPI payment. For an advance, confirm the remaining balance and
   due status with the customer.
5. Save once and use the resulting invoice number. A retry of the same pending
   action is safe; do not submit a new sale to work around a network spinner.
6. Print or share the invoice and verify the customer, totals, payment, Rx, billed-by
   name, and delivery details before handing it over.

## Offline behavior

If the app is offline, continue only when the app preserves the draft. Keep the
same sale/payment retry flow and wait for sync. Do not clear site data or sign out
while an offline draft is pending. If sync fails, note the customer and local
invoice/draft details and contact the admin. The billed-by choice may come from the
device's cached eligible identities; the server checks that a new sale is still
authorized when it syncs.

## Corrections and end of day

- Ask an admin to handle cancellation, refund, user access, catalog lifecycle,
  shop settings, and brand-logo changes.
- Reconcile cash and UPI receipts against paid/advance/refund records.
- Review dues and deliveries, then report discrepancies before closing.
- Never change a customer/catalog name to rewrite an old bill; invoices retain
  snapshots intentionally.

## What to report

Report the time, shop, invoice number or customer, exact error message, online or
offline state, and whether money was collected. Do not send passwords, setup
tokens, cookie files, or database exports in chat or email.
