# PROMPTS.md — Build plan and Omnirush prompts

## How to use
1. Create an empty project folder. Put `AGENT.md`, `SCHEMA.sql` and this file in it.
2. Paste **Prompt 0** once, then the phase prompts **one at a time, in order**.
3. After each phase: run the app, go through the "Done when" list yourself, and fix problems **before** the next phase.
4. If the agent drifts (adds stock tracking, another framework, a paid Cloudflare product), paste the **Correction prompt** at the bottom.

**Order of work:** P1 Scaffold → P2 Auth → P3 Settings → P4 Customers/Rx → P5 Sale wizard → P6 Payments + UPI QR → P7 Invoice → P8 Reports/PWA/Export → P9 Hardening → Go-live.

---

## Prompt 0 — Context (paste first, once)

```
You are building a production-grade billing and customer-history system for an optical business with two shops (more can be added) on one platform.

Before doing anything:
1. Read AGENT.md and SCHEMA.sql completely. They are the source of truth.
2. Read the Blaze framework docs: https://blaze.monarcpro.app/llms.txt and every page you need from it (quickstart, routing, request, response, middleware, error-handling, security middleware, cloudflare-bindings, sub-routers, typescript). Blaze is NOT Hono or Express; use only APIs that appear in its docs.

Rules:
- Free-forever on Cloudflare Workers Free plan: Workers + Static Assets + D1 only. No R2, KV, Queues, Durable Objects or AI.
- Server is authoritative for totals, GST, permissions and invoice numbers.
- No stock tracking, no order/delivery tracking, no payment gateway.
- Do not add dependencies beyond those listed in AGENT.md without asking me.
- Work on ONE phase at a time. Do not build ahead.
- If anything is ambiguous or the docs contradict AGENT.md, stop and ask me.

Reply with: (a) a 10-line summary of your understanding, (b) the questions you have, if any. Do not write code yet.
```

---

## Prompt 1 — Scaffold, schema, first deploy

```
PHASE 1: Scaffold, schema, deploy skeleton. Re-read AGENT.md first.

Build:
1. Scaffold a Blaze project (npm create blazefw-app@latest or equivalent) with TypeScript strict, plus a Vite + React + TS app in /web, Tailwind configured to use CSS variables, and /shared for pure TS.
2. wrangler.toml: D1 binding DB, static assets from web/dist with SPA fallback, /api/* handled by the Worker first. Verify the exact asset-routing syntax in current Cloudflare docs.
3. migrations/0001_init.sql from SCHEMA.sql (exactly). Add npm scripts: dev (worker + web), build, typecheck, test, db:migrate:local, db:migrate:remote, deploy.
4. src/index.ts using createApp<Env>(): security headers, a global error handler returning { error, code } JSON, request-id, and GET /api/health returning { ok: true }.
5. A placeholder React page that fetches /api/health and shows the status in the Apple-like style from AGENT.md §9 (just the base tokens and layout shell, nothing else).
6. Vitest set up for /shared with one trivial test.
7. A seed script (local only) that creates 2 sample shops and a handful of categories (Frame, Lens, Contact Lens, Sunglasses, Accessory) with placeholder rates of 0.

Do NOT build auth or any feature yet.

Done when:
- npm run typecheck, build and test pass.
- Locally: /api/health works and the React page loads from the Worker on one origin.
- I can deploy to workers.dev with one command and the same page works there.
- Report: the commands to run, the file tree, and anything you had to deviate on.
```

---

## Prompt 2 — Auth, sessions, roles

```
PHASE 2: Authentication and roles. Re-read AGENT.md §4 and §8.

Build (backend):
1. lib/crypto: PBKDF2-SHA256 hashing with WebCrypto (format "iterations:salt:hash"), constant-time compare, random token + SHA-256 helper. Make the iteration count a single constant. Start at 100000.
2. middleware: requireAuth (cookie -> sha256 -> sessions row -> active user, enforce expiry, sliding refresh, set req.user), requireRole('admin'), requireShop (checks the user is assigned to the shop, admins pass).
3. Routes: POST /api/auth/setup (only when users table is empty, needs SETUP_TOKEN secret, creates first admin, then 404s), POST /login, POST /logout, GET /me (user + accessible shops), POST /change-password.
4. Login throttling in D1 (login_attempts): 5 failures -> 15 min lock per username and per IP. Generic error messages (never reveal whether the username exists).
5. Cookie via res.cookie: HttpOnly, Secure, SameSite=Strict, Path=/. CSRF guard: mutating requests must send Content-Type application/json and X-Requested-With.
6. Audit rows for login, login_failed, logout.
7. Password policy: admin >= 10 chars; shopkeeper >= 6 chars (digits-only PIN allowed).

Build (frontend):
1. First-run /setup screen (only reachable if the API says setup is open), login screen (branded with app name from GET /api/settings/theme - stub this endpoint with defaults), auth context, protected routes, role-aware route guard, logout.
2. Clean Apple-like login: centered card, large inputs, clear error text, loading state.

Tests: unit tests for hashing helpers; a documented manual checklist for 401/403 behavior.

Done when:
- First-run setup creates the admin once; a second attempt returns 404.
- Wrong password 5 times locks the account for 15 minutes.
- Session cookie is HttpOnly; logging out invalidates it server-side.
- A shopkeeper account (create one via a temporary seed) gets 403 on a test admin-only route.
- IMPORTANT: deploy to the Workers Free plan and confirm login does not hit a CPU-time error. If it does, lower the iteration count to the highest value that works reliably and record it in AGENT.md §14.
```

---

## Prompt 3 — Settings: shops, users, catalog, theme, tax

```
PHASE 3: Admin settings. Re-read AGENT.md §4, §5.4, §9 (theme), §11.

Build (backend, admin-only except where noted):
1. Shops: GET/POST/PATCH /api/shops (GET for shopkeepers returns only their assigned shops with public fields). Fields per SCHEMA: name, address, phone, state/state_code, gstin (optional), tax_inclusive, upi_vpa, upi_payee_name, invoice_prefix/format, logo (data URL, <=150KB validated), invoice accent/header/footer/terms, paper size, active.
2. Users: list/create/patch/deactivate, reset password, assign shops (PUT /users/:id/shops), revoke sessions. A shopkeeper must have >=1 shop.
3. Catalog: categories (name, kind, requires_rx, hsn, gst_rate_bp, sort, active) and products (category, name, brand, default price, optional hsn/rate override, details_json, active). GET /api/catalog for all roles returns active items only plus catalog_options (lens types, indexes, coatings).
4. Settings: GET/PUT /api/settings/theme (GET is PUBLIC), /general, /catalog_options. Validate theme: accent hex, radius ('soft'|'round'), font ('system'|'inter'), default mode ('auto'|'light'|'dark'), app name.
5. Every change writes an audit_log row. Enforce requireRole('admin') server-side.

Build (frontend, Settings area visible ONLY to admin):
1. Settings home with simple sections: Shops, Users, Catalog, Branding, Tax & Invoice, Backup (stub), Audit log.
2. Shops form: includes a clearly labelled optional "GSTIN" field with helper text "Leave empty to issue bills without GST". Logo upload with client-side resize.
3. Users screen: create shopkeeper, assign shops, reset password/PIN, deactivate.
4. Catalog screens: fast add/edit, drag-free simple ordering, active toggle. Seed-friendly defaults.
5. Branding screen: accent color picker with live preview, app name, logo, corner style, font, default mode. Enforce a WCAG AA contrast check and block unreadable accents. Apply theme via CSS variables at app start and cache it in localStorage to avoid a flash.
6. Shopkeeper must never see Settings in navigation, and direct URL access shows a polite "No access" page.

Done when:
- Admin can create both shops with different names, UPI IDs, prefixes; one with GSTIN, one without.
- Changing the accent color re-themes the entire app instantly and persists after reload; unreadable colors are rejected.
- A shopkeeper calling any admin API gets 403 (verify with the checklist).
- Audit log shows every change.
```

---

## Prompt 4 — Customers and prescriptions

```
PHASE 4: Customers and prescriptions. Re-read AGENT.md §5.5 and §5.6.

Build (shared):
- shared/rx.ts: validation + formatting per AGENT.md §5.5 (SPH/CYL step 0.25 and ranges, AXIS 0-180 integer required when CYL != 0, ADD range, PD range), signed display format, "copy right eye to left" helper. Unit tests including edge cases.

Build (backend):
- Customers: GET /api/customers?q=&cursor= (search by name prefix/contains or phone contains; paginated, max 100), POST (name + phone required; others optional), GET /:id (profile + sales summary with shop name + dues + latest prescriptions), PATCH. Phone is NOT unique.
- Prescriptions: GET/POST /api/customers/:id/prescriptions. Immutable (no update/delete). Validate with shared/rx.ts on the server.
- Audit rows for create/edit.

Build (frontend):
- Customers list with search-as-you-type (debounced), empty and loading states.
- Customer detail: contact info, dues badge, sales history, prescription history, "Add prescription".
- Reusable <CustomerPicker/> (search, pick, inline "Add new" with name + phone only) to be used by the sale wizard.
- Reusable <RxForm/>: R/L grid for SPH, CYL, AXIS, ADD front and center; collapsible "More" for PD, prism/base, vision, purpose, doctor, notes, rx date. Numeric keypads, +/- steppers by 0.25, inline validation messages, "Copy right to left".

Done when:
- I can add a customer in under 10 seconds with only a name and a phone.
- Two customers can share a phone number.
- Invalid prescriptions (e.g. CYL without AXIS) are rejected on client AND server with clear messages.
- A saved prescription cannot be edited, only superseded.
```

---

## Prompt 5 — Sale wizard and totals/GST

```
PHASE 5: Sale creation (without payment UI yet). Re-read AGENT.md §5.1, §5.4, §9, §10.

Build (shared, pure + heavily tested):
- shared/money.ts (paise helpers, INR formatting).
- shared/gst.ts + shared/totals.ts: compute line and sale totals for GST on/off, inclusive/exclusive, CGST+SGST vs IGST, proportional discount allocation, per-line rounding to the paisa, sale round-off to the nearest rupee. Pure functions, no I/O. Tests covering: no GSTIN (no tax at all), inclusive, exclusive, multi-rate lines, discount amount and percent, IGST, rounding edge cases, zero-rate lines.

Build (backend):
- POST /api/sales: body = client UUID, shop_id, customer_id, prescription_id?, items[], discount, notes. Server loads the shop and catalog, recomputes everything using shared/totals.ts (never trust client totals), decides gst_applied from shop.gstin, snapshots shop/customer/rates, and creates the sale atomically with DB.batch: counter upsert + increment, sale insert with seq from the counter, items, audit row. Invoice number from the shop format; implement tokens {PREFIX} {FY} {SEQ4} in a tested helper. Financial year is Asia/Kolkata 1 April - 31 March.
- Idempotency: a repeated request with the same sale id returns the existing sale and creates nothing (the batch must roll back the counter increment on conflict). Test this.
- Shopkeepers can only create sales for assigned shops.
- GET /api/sales (filters shop, q = invoice no / customer name / phone, status, date range, cursor) and GET /api/sales/:id (items, payments, snapshots, derived paid/balance).

Build (frontend):
- The sale wizard as full-screen steps with a sticky bottom bar showing the live total and the primary button. Steps: 1 Customer (CustomerPicker), 2 Items (category -> product -> price; multiple items; lens detail chips from catalog_options; qty; per-sale discount amount or %), 3 Prescription (RxForm, "Use last prescription", skipped automatically when no item has requires_rx but always available), 4 Review (totals preview; GST lines only when the shop has a GSTIN). Payment step is a placeholder "Save as unpaid" for now.
- Shop auto-selected for single-shop users; shop switcher only when the user has several.
- Draft autosave to localStorage on every change and restore after refresh. Clear after successful save.
- Client sends a UUID, shows "No connection - your sale is safe on this device" with Retry on failure; retry never duplicates.

Done when:
- A common sale is completed in 6 taps or fewer after the customer is chosen.
- Totals on screen equal totals saved by the server for every GST scenario.
- A shop without a GSTIN produces sales with zero GST fields; a shop with a GSTIN produces correct breakup.
- Two rapid duplicate submissions create exactly one sale; invoice numbers are consecutive per shop.
- Refresh mid-wizard restores the draft.
```

---

## Prompt 6 — Payments, advance/balance, UPI QR

```
PHASE 6: Payments. Re-read AGENT.md §5.2 and §5.3.

Build (shared):
- shared/upi.ts: buildUpiLink({ vpa, name, amountPaise, note }) returning upi://pay?pa=&pn=&am=&cu=INR&tn= with proper URL-encoding and amount formatted to 2 decimals. Unit tests.

Build (backend):
- Extend POST /api/sales to accept an optional first payment { id (UUID), method: 'cash'|'upi', amount, upi_ref? } inside the same batch. Server sets kind: 'full' if amount == total, else 'advance'. Reject amount > total.
- POST /api/sales/:id/payments (idempotent by payment UUID): kind 'balance'; reject if amount > current balance or sale is cancelled; shopkeeper only for assigned shops.
- Admin-only: POST /api/sales/:id/refund (kind 'refund', cannot exceed paid) and POST /api/sales/:id/cancel (reason required; keeps invoice number; status cancelled).
- Derived paid/balance/status (Paid / Due / Cancelled) everywhere; never stored.
- GET /api/reports/dues?shop= (sales with balance > 0, grouped by customer) and make sure Home can show it.
- Audit rows for every payment/refund/cancel.

Build (frontend):
- Payment step in the wizard: segmented "Full | Advance". Segmented "Cash | UPI". Amount field (prefilled with total; for Advance the shopkeeper types the advance and sees the balance live).
- UPI: after the amount is set, show a large QR of the UPI link with the amount and payee name above it, and a "Payment received" button. Only when pressed is the payment recorded. If the shop has no UPI ID: show a clear message (admin gets a link to Settings).
- Home: "Dues" list. Sale detail: payments timeline + "Collect balance" using the same Cash/UPI + QR component for the balance amount.
- Status badges: Paid (green), Due (amber), Cancelled (grey).
- Admin-only buttons for Cancel and Refund with confirmation sheets.

Done when:
- Advance of any amount saves; the balance is collected later with cash or UPI; balance reaches 0 and status becomes Paid.
- The QR scans correctly in a UPI app showing the typed amount and the right shop's payee.
- Overpayment is rejected. Retrying a payment never duplicates it.
- Shopkeeper cannot cancel or refund (403).
```

---

## Prompt 7 — Invoice, print/PDF, share

```
PHASE 7: Invoice. Re-read AGENT.md §11.

Build:
1. A print-optimised <Invoice/> component rendered from the SALE SNAPSHOT only (never live settings). Print CSS with @page size from the shop's paper_size: A4 and compact THERMAL80 layouts.
2. Content exactly as AGENT.md §11: shop logo/name/address/phone; GSTIN, HSN and tax breakup ONLY when the sale has gst_applied; title "Invoice" or "Tax Invoice"; CANCELLED watermark when cancelled; invoice no + date (IST); customer; items; discount; round-off; total; payments received list; Paid and Balance due; prescription block when present; footer/terms; thank-you line.
3. Per-shop branding: logo, accent color, header/footer text.
4. A /invoice/:saleId route and a "Print / Save PDF" button that calls window.print() with print CSS hiding all app chrome. A preview screen is shown after the sale is saved.
5. WhatsApp share button: https://wa.me/<customer phone with country code 91 if 10 digits>?text=<short message with shop name, invoice no, total, paid, balance>.
6. Make sure the invoice works offline for already-loaded sales.

Done when:
- Both shops print visibly different bills (name, logo, colors, prefix, numbering).
- A shop with no GSTIN prints a bill with no mention of GST, GSTIN, HSN or tax anywhere.
- A shop with a GSTIN prints a correct Tax Invoice.
- Changing shop settings afterward does NOT change an already issued bill.
- Saving as PDF from the browser print dialog gives a clean, single-page A4 bill for a typical sale; thermal layout fits 80 mm.
```

---

## Prompt 8 — Reports, PWA/offline, export, polish

```
PHASE 8: Reports, offline, export, polish. Re-read AGENT.md §9, §10.

Build:
1. Reports: day summary per shop (sale count, total billed, cash received, UPI received, refunds, dues collected); shopkeeper sees own shop(s) for a chosen day, admin can see all shops and a date range.
2. PWA: manifest (name/colors from theme where possible), icons, service worker caching the app shell; stale-while-revalidate for GET /api/catalog and /api/settings/theme only; NEVER cache other /api responses. Online/offline indicator. Update-available prompt.
3. Export (admin): GET /api/export/:entity.csv for customers, sales, payments, prescriptions. Page the queries and stream the CSV so the Worker never builds a huge string in memory. Add a Backup screen in Settings explaining Export and D1 restore.
4. Polish: skeleton loaders, empty states, consistent toasts, keyboard support, focus rings, reduced-motion, dark mode, safe-area padding on mobile, large-text friendliness, 404 page, session-expired handling (return to login without losing the draft).
5. Performance: confirm list endpoints are indexed and limited; no N+1 queries.

Done when:
- The app installs on a phone, opens with no connection, and shows a clear offline state; a sale draft survives going offline and can be saved on reconnect without duplicates.
- Reports match the sum of recorded payments exactly.
- Export works for a few thousand rows without hitting CPU errors on the Free plan.
- Lighthouse accessibility >= 90 on the main screens.
```

---

## Prompt 9 — Security and production hardening (review pass)

```
PHASE 9: Hardening. Do NOT add features. Audit the whole codebase against AGENT.md and fix problems.

Checklist - report PASS/FAIL for each, then fix every FAIL:
1. Every API route has the correct auth/role/shop guard; list every route with its guard in a table. Test IDOR: a shopkeeper cannot read or write another shop's sales/payments by changing IDs.
2. All SQL is parameterised; no string-built SQL anywhere.
3. All request bodies/queries validated with Zod; sensible size limits; consistent {error, code} responses; no stack traces leaked.
4. Cookie flags correct; CSRF guard on all mutating routes; security headers present; CSP does not break the app and blocks inline scripts.
5. Passwords/PINs never logged or returned; login throttle works; sessions revoked on password reset and user deactivation.
6. Money: no floating-point math on money anywhere; totals recomputed server-side; overpayment and negative amounts rejected; payments append-only.
7. Idempotency verified for sale create and payment add under rapid duplicate requests.
8. Invoice numbering gap-free per shop per FY, even after a failed save; cancelled sales keep their numbers.
9. Free-plan fit: no endpoint likely to exceed the CPU budget; no use of any non-free Cloudflare product; list queries limited.
10. Theme/branding: contrast check enforced; no hard-coded colors outside tokens.
11. No dead code, no leftover TODOs, no console.log of personal data. Typecheck, lint (if configured), tests and build all pass.

Finish with a short "known limitations" list.
```

---

## Go-live checklist (you, not the agent)

- [ ] `wrangler login`, create the D1 database, put the real `database_id` in `wrangler.toml`
- [ ] `npm run db:migrate:remote`
- [ ] `wrangler secret put SETUP_TOKEN`, open `/setup`, create the owner account, then **rotate/delete** the secret
- [ ] In Settings: create both shops (names, addresses, UPI IDs, invoice prefixes, GSTIN only if registered), catalog (categories with HSN/GST rates confirmed **with the client's accountant**), shopkeeper accounts
- [ ] Test sale per shop: cash full, UPI advance + later balance, print both bills
- [ ] Scan the UPI QR with a real UPI app for a small amount; confirm the payee is the right shop
- [ ] Install the PWA on the shop's phone/tablet
- [ ] Monthly: Settings → Export → keep a copy of the CSVs
- [ ] Optional: attach a custom domain (free on Cloudflare if the domain is on it)

---

## Correction prompt (paste when the agent drifts)

```
Stop. Re-read AGENT.md sections 1, 2 and 13. You added or changed something outside the current phase, scope or constraints (state exactly what: ____). Revert that part, keep the rest, and continue with the current phase only. Do not add dependencies, Cloudflare products, features or schema changes without asking me first.
```

## Bug-fix template

```
BUG: <one-line title>
Where: <screen / endpoint>
Steps: 1) ... 2) ... 3) ...
Expected: ...
Actual: ... (paste the error / response body if any)
Role and shop used: <admin | shopkeeper, which shop>
Rules: Fix the root cause, not the symptom. Re-read the relevant AGENT.md section. Add or update a test if this is logic in /shared. Do not change unrelated code. Report what you changed and why.
```

---

# Extra prompts

## Prompt G — Add Git and GitHub (paste this NOW, before the next phase)

Git was not set up from the start. This prompt adds it and commits the existing work in a clean sequence.
Do this once, right away. After it, every phase ends with commits (see AGENT.md §13).

**Before you paste it (you do these, not the agent):**
1. On github.com, create a new **private** repository (no README, no .gitignore, no license). Copy its URL.
2. Make sure your machine can push to GitHub: run `gh auth login`, or have an SSH key added to your account. Never paste tokens or passwords into the agent chat.

```
Add Git version control to this project and commit the existing work properly. Re-read AGENT.md §13 first.

STEP 1: Inspect, change nothing yet
- Run git status. Confirm there is no repository yet. List the top-level files and folders and tell me which phases of PROMPTS.md already exist in the code (P1 scaffold, P2 auth, P3 settings, ...).

STEP 2: Prepare
- git init, set the default branch to main.
- Create .gitignore covering at least: node_modules, dist, web/dist, .wrangler, .dev.vars, .env, .env.*, *.log, .DS_Store, coverage, local D1 state, editor folders. Keep migrations/, shared/, src/, web/, AGENT.md, UI.md, PROMPTS.md, SCHEMA.sql tracked.
- Secret scan BEFORE the first commit: search the whole tree for tokens, passwords, API keys, SETUP_TOKEN values, private keys. If anything secret is in a tracked file, move it to wrangler secrets / .dev.vars (gitignored), and tell me. Also add a .dev.vars.example with variable names only, no values.
- Do not set a global git config. If user.name/user.email are missing, ask me for them and set them for this repo only.

STEP 3: Retroactive commits (best effort, honest history)
- Reconstruct the history by committing the EXISTING code in logical groups, in this order, using Conventional Commits. Skip any group that does not exist yet:
  1. chore: add project brief and docs (AGENT.md, UI.md, PROMPTS.md, SCHEMA.sql, .gitignore, .dev.vars.example)
  2. chore: scaffold Blaze worker and Vite React app
  3. feat(db): add initial D1 schema migration
  4. feat(api): health endpoint, error handler, security headers
  5. feat(web): base layout shell and theme tokens
  6. chore: add scripts, wrangler config and test setup
  7. then, for each further phase present in the code, one commit per coherent unit (for example: feat(auth): ..., feat(settings): shops and users, feat(settings): catalog and theme, feat(customers): ..., test(shared): ...)
- Use git add with specific paths per commit, not git add -A. Each commit message: a short subject (max 72 chars), then a body of 1 to 4 lines on what and why.
- Do NOT backdate commits and do NOT pretend the history is older than it is. All commits get today's date. Do NOT edit source code to make the history look neater. If a commit cannot build on its own because later code was written together with it, say so in that commit body.
- After the last commit, run: typecheck, build and tests, and tell me the result. git status must be clean.
- Create tags for finished phases that exist: v0.1.0-p1, v0.2.0-p2, and so on, on the commit where that phase is complete (annotated tags with a one-line message).

STEP 4: GitHub
- Add the remote I give you: <PASTE YOUR GITHUB REPO URL HERE>
- Push main and all tags. If authentication fails, tell me exactly what failed and what I need to do. Do not ask me for a token.
- Do not enable force-push. Never use --force.

STEP 5: Ongoing rules (apply from now on)
- Work on a short-lived branch per phase: feat/p<N>-<name>. Commit in small logical steps. When the phase passes typecheck, build and tests, merge to main with a merge commit (git merge --no-ff), tag it, push.
- Commit messages follow Conventional Commits: feat, fix, chore, refactor, test, docs, style. Scope in brackets when useful.
- Never commit secrets, .dev.vars, .env, database dumps or customer data. Never commit a failing build to main.
- Add a "Git rules" note to the end of AGENT.md section 13 if it is not already there, and add a CHANGELOG.md with one line per phase tag.

Finish with: the commit list (git log --oneline --decorate), the tags, the remote URL, and anything I need to do by hand.
```

---

## Prompt 10 — UI redesign (paste ONLY after Phases 1 to 9 are finished and merged)

Put `UI.md` in the project root first. Commit it before you start (`docs: add UI design system`).

```
PHASE 10: UI redesign. The current interface is too heavy and ugly. Replace the entire look with the design system in UI.md. Re-read UI.md completely and AGENT.md §9 (UI.md overrides it where they differ).

Create a branch feat/p10-ui-redesign. This phase changes appearance and interaction polish only. Do NOT change business logic, API contracts, schema, permissions, totals, GST rules or invoice content/numbering. If a UI change seems to need one of those, stop and ask.

Do, in this order, committing after each step:
1. Tokens and fonts: implement the CSS variables from UI.md §2 (light, dark, auto), map them in Tailwind (bg, surface, fg, muted, rule, accent, accent-contrast, danger), remove every hard-coded hex color and every shadow, gradient and blur across the app. Self-host Satoshi and Inter as woff2 (no CDN). Add tabular numerals for all money and prescription values. Tell me where you got the Satoshi files and remind me to confirm its license.
2. Base components per UI.md §6: Button, Input, SegmentedControl, SearchField, ListRow, Badge, Toast, BottomSheet/Dialog, EmptyState, Skeleton, BottomBar, MoneyText. Build each once, use them everywhere, delete the old duplicates.
3. Navigation and layout per §4 and §7: bottom tabs on mobile, left rail on desktop, container widths, safe-area padding.
4. Rebuild every screen to the blueprints in §7: Login, Home, Sale wizard (all 5 steps), Sale detail, Customers (list and detail), Reports, Settings (all sections).
5. Prescription grid per §6: 2x4 grid with steppers, tabular signed values, axis disabled when CYL is 0, Copy right to left, Use last prescription, collapsible More details.
6. Status system per §5: Paid (outlined with check), Due (filled foreground), Cancelled (muted, struck number). Remove all green/amber/red status chips. Danger color only for errors and destructive confirmations.
7. UPI QR panel per §9: black on white tile in both modes, large amount in Satoshi, payee name, "Payment received" as the one accent action.
8. Invoice per §8: white paper, black text, per-shop accent used once, A4 and 80mm layouts, no app chrome when printing. Content and GST logic must stay exactly as they are.
9. Branding settings per §13: app name, logo, accent color (with the contrast check against both modes and against accent-contrast), default mode. Remove the font and corner-style options. Live preview card. Apply the theme from tokens at startup and cache it to avoid a flash.
10. States and copy: loading skeletons, empty states, error states and all microcopy rewritten per §11 (plain English, no emoji, no exclamation marks). Motion per §10 with reduced-motion support.
11. Review pass against the §15 checklist on every screen at 360px, 768px and 1280px, in light and dark, and with two different custom accent colors. Fix what fails.

Rules: exactly one accent element per screen. No second accent color. No new dependencies except the font packages and one icon set (Lucide). Keep all tests passing and add tests for the contrast-check helper.

Finish with: a table of every screen with PASS/FAIL against UI.md §15, screenshots or a description of each screen at 360px, the commit list, and anything you deviated on. Then merge to main with --no-ff, tag v1.0.0-ui, and push.
```
