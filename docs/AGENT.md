# AGENT.md — Optical Shop Billing Platform

> Read this file fully before every task. It is the source of truth for scope, rules and conventions.
> The database schema lives in `SCHEMA.sql`. Build one phase at a time (see `PROMPTS.md`).
> Working title: **Optical POS**. The app name is a setting, never hard-coded.

---

## 1. What this is

A billing and customer-history system for an optical business with **two shops** (more can be added) on **one platform**.
Each shop has its own name, address, UPI ID, invoice prefix and (optionally) GSTIN, and prints its own bill.

The shopkeeper's job must take very few taps:
**New sale → customer → items → prescription → payment → invoice.**

### Non-goals (do NOT build)
- Stock / inventory tracking
- Order, delivery or "ready for pickup" tracking
- Payment-gateway integration or automatic UPI confirmation
- Customer-facing login or portal
- Multi-currency (INR only)
- Server-side PDF generation

If a task seems to need one of these, stop and ask.

---

## 2. Hard constraints

1. **Runs free, forever, on Cloudflare Workers (Free plan).** Use only: Workers, Static Assets, D1. Do **not** use R2, KV, Queues, Durable Objects, Workers AI or any paid or card-required product.
2. **Free-plan CPU budget is tiny (~10 ms per request).** No heavy loops, no server PDF/image work, no big JSON transforms. Keep handlers thin; push work to SQL or to the browser.
3. **Backend framework: Blaze** (`blazefw`, Express-style). Docs: https://blaze.monarcpro.app/llms.txt — read the relevant pages before writing backend code. Do **not** use Hono/Express idioms from memory.
4. **One Worker, one deploy.** The Worker serves `/api/*`; static assets serve the React app (SPA fallback).
5. **Minimal dependencies.** Ask before adding any package not listed in §3.
6. **Money is integer paise everywhere.** Never use floats for money.
7. **Server is the authority.** Totals, GST, balances, permissions and invoice numbers are computed/enforced on the server. The client only displays and previews.

---

## 3. Stack

| Layer | Choice |
|---|---|
| Runtime | Cloudflare Workers + Static Assets |
| Backend | Blaze (`blazefw`), TypeScript |
| Database | Cloudflare D1 (SQLite), plain SQL migrations in `/migrations` |
| Validation | Zod (shared schemas in `/shared`) |
| Frontend | React + Vite + TypeScript, React Router |
| Styling | Tailwind CSS driven by **CSS variables** (theme tokens) |
| Data fetching | TanStack Query (optional but preferred) |
| QR | `qrcode` (browser only) |
| Tests | Vitest for `/shared` and pure logic |
| Tooling | Wrangler |

### Repo layout
```
/
├─ AGENT.md  PROMPTS.md  SCHEMA.sql
├─ wrangler.toml
├─ package.json
├─ migrations/            # 0001_init.sql, 0002_..., 0003_... (never edit applied ones)
├─ shared/                # pure TS used by BOTH worker and web
│   ├─ money.ts           # paise helpers, formatting
│   ├─ gst.ts             # tax calculation (pure, tested)
│   ├─ rx.ts              # prescription validation/formatting
│   ├─ totals.ts          # sale totals calculation (pure, tested)
│   └─ schemas.ts         # Zod schemas / API types
├─ src/                   # Worker (Blaze)
│   ├─ index.ts           # createApp, middleware, mount routers, export fetch
│   ├─ types.ts           # Env, request augmentation
│   ├─ middleware/        # requireAuth, requireRole, requireShop, errors
│   ├─ routes/            # auth, shops, users, categories, customers, sales, reports, settings, export
│   └─ lib/               # crypto (PBKDF2, tokens), db helpers, audit, fy/date helpers
└─ web/                   # Vite React app (builds to web/dist)
    └─ src/ (pages, components, hooks, lib, styles)
```

### wrangler.toml essentials
- `main = "src/index.ts"`, `compatibility_date` = date of scaffold.
- D1 binding **`DB`**.
- `[assets] directory = "./web/dist"`, SPA fallback (`not_found_handling = "single-page-application"`), and make `/api/*` run the Worker first (`run_worker_first`). **Verify the exact syntax in current Cloudflare docs before writing it.**
- Secrets only via `wrangler secret` (e.g. `SETUP_TOKEN`). Never commit secrets.

---

## 4. Roles & permissions

Two roles: `admin` (super admin) and `shopkeeper`.

| Capability | admin | shopkeeper |
|---|---|---|
| Create sale, add customer, record payment, print invoice | all shops | **assigned shops only** |
| View customers + their history | yes | yes (customers are shared across shops) |
| View sales | all shops | assigned shops only |
| Cancel a sale / record a refund | yes | **no** |
| Shops, users, theme, invoice settings | yes | **no (no access, API returns 403)** |
| Category/lens-name create and rename | yes | yes; hide/unhide and reorder remain admin-only |
| Reports (day summary, dues) | all shops | own shop(s), day view |
| Export / backup | yes | no |
| Audit log | yes | no |

**Enforce on the server in every route.** Hiding UI is cosmetic only. A shopkeeper must never be able to reach admin data by calling the API directly, or read another shop's sales by changing an ID.

---

## 5. Domain rules (the important part)

### 5.1 Sales and invoices
- A sale belongs to exactly one shop and one customer.
- **Invoice number is assigned by the server**, per shop per financial year, **gap-free**, format from the shop setting, default `{PREFIX}/{FY}/{SEQ4}` e.g. `SHOP1/26-27/0001`.
- Financial year = 1 April → 31 March, computed in **Asia/Kolkata**. Store timestamps as UTC ISO strings; display in IST.
- Sale ID is a **client-generated UUID** (idempotency key). A retried request with the same ID returns the existing sale and never creates a duplicate.
- Sale creation is **one atomic `DB.batch([...])`**: (1) increment `invoice_counters`, (2) insert sale using the counter value via subquery, (3) insert items, (4) insert first payment (if any), (5) insert audit row. If anything fails, the whole batch rolls back (no counter gap).
- **Never delete** sales or payments. Cancel instead (admin only): status → `cancelled`, reason required, number stays used and printed as CANCELLED.
- **Snapshots:** save shop/customer details, `paper_format`, `billed_by`, category/lens names, prices and tax rates. New item `name` equals the category; legacy item names remain a secondary label. Settings/catalog renames never change old bills. Legacy HSN columns are unused.
- New shop snapshots save only an immutable `logo_asset_id`; `shop_logo_assets` stores each distinct image once and rejects UPDATE/DELETE. Detail responses resolve `shop_logo_data_url` separately and offline sale caches retain it. Old embedded-image snapshots/caches still render; never rewrite old invoices or resolve their logo from live shop settings. Shop/sales/customer-history lists contain no image bytes or snapshots.
- Optional `delivery_date` is stored as a valid IST `YYYY-MM-DD` value that is today or later, and selected reusable `logo_ids` are stored in order in the sale snapshot. Brand logo assets are append-only: admins may update name, active state, and sort order, but never replace image data or delete a row.

### 5.2 Payments (advance + balance)
- Methods: `cash` or `upi` only.
- A sale may be paid **in full** at creation, or with an **advance** (any amount from 0 < advance < total, or zero advance allowed), with the **balance** collected later.
- `paid = SUM(payments)` (refunds subtract), `balance = total − paid`. `sales.paid_paise` is a cached, reconciled read optimization; **payments remain the source of truth**, and the cache is updated atomically with every payment write. Status shown to users: `Paid` (balance 0), `Due` (balance > 0), `Cancelled`.
- Payment `kind`: `full`, `advance`, `balance`, `refund`. The server sets it.
- Payments are **append-only**. Fix mistakes with a reversing `refund` row (admin), never an edit.
- Overpayment is rejected: amount must be ≤ current balance.
- UPI payments take an optional reference (last digits of UTR).
- Each payment ID is also client-generated for idempotency.

### 5.3 UPI QR
- No gateway. Build a standard UPI link in the **browser** and render it as a QR:
  `upi://pay?pa=<VPA>&pn=<shop name>&am=<amount, 2 decimals>&cu=INR&tn=<invoice no or note>`
  (URL-encode every value.)
- VPA and payee name come from the **selected shop's** settings. If the shop has no VPA, the UPI option shows "Add UPI ID in Settings" (admin) or is disabled with a clear message (shopkeeper).
- The QR shows the **amount the shopkeeper typed** (advance, balance or full). Large QR, amount shown above it.
- The app **cannot know** if the customer paid. The shopkeeper confirms with a clear **"Payment received"** button; only then is the payment recorded. Never record a UPI payment automatically.

### 5.4 GST (optional, per shop)
- **GST is applied only if the shop's `gstin` is filled.** If empty: no GST calculation, no GST lines, no GSTIN, no HSN, and the document is titled **"Invoice"**. Do not mention GST anywhere on the bill.
- If `gstin` is filled: document title **"Tax Invoice"**, show GSTIN and tax breakup. Never render HSN on any invoice.
- GST rates are typed per item in basis points (1200 = 12%). Do **not** hard-code any rate.
- Shop setting `tax_inclusive` (default true): prices include GST (back-calculate) or GST is added on top.
- Split: CGST + SGST by default (intra-state). Use IGST only if the shop's state code and the customer's state code are both set and differ.
- Discount is entered once per sale (amount or %) and **allocated proportionally across lines** before tax.
- Round each computed tax amount to the nearest paisa; put any total rounding to the nearest rupee in `round_off_paise`.
- Snapshot `gst_applied`, `tax_inclusive` and every rate into the sale at creation.
- The tax logic lives in `shared/gst.ts` + `shared/totals.ts`, is **pure**, has unit tests, and is used by both server (authoritative) and client (preview). Server result wins.

### 5.5 Prescriptions
- Attached to a **customer**, versioned: **never edit a saved prescription; add a new one.** A sale may reference one prescription (optional: sunglasses/accessory sales don't need one).
- **Core fields (required group when a prescription is entered):** per eye (R and L) — `SPH`, `CYL`, `AXIS`, `ADD`.
- **Optional but must exist in the data model and UI ("More" section):** PD (total and/or mono R/L), prism + base per eye, distance/near vision, notes, doctor name, rx date, purpose.
- Validation (in `shared/rx.ts`, message-friendly):
  - SPH: −20.00 to +20.00, step 0.25
  - CYL: −10.00 to +10.00, step 0.25
  - AXIS: integer 0–180, **required if CYL ≠ 0**, ignored/blank if CYL = 0
  - ADD: 0.00 to +4.00, step 0.25
  - PD: 20–80 mm
- Display format: signed with two decimals (`+1.25`, `−0.75`, `PL`/`0.00` as configured).
- The sale wizard offers **"Use last prescription"** and **"Copy right eye to left"**.
- A category flag `requires_rx` decides whether the prescription step appears; it can always be skipped for non-rx items.

### 5.6 Customers
- Phone is required and **searchable but NOT unique** (families share numbers). Search by name or phone; show all matches.
- Adding a customer inline needs only **name + phone**. Everything else is optional.
- Customers are shared across all shops. Their history shows sales (with shop), dues and prescriptions.
- Customer name/phone search uses the append-only-schema `customer_search_tokens` table. Name words are lowercase ASCII letter/digit tokens split on other characters and queried by `(token, customer_id)` prefix ranges; phones are stored as digit-only full values plus last-four values. Every name word intersects. Customer writes update tokens in the same D1 batch. Sales searches name/phone/invoice, Home searches name/invoice only; invoice sequence lookup remains separate.
- Shop contact phones may contain one or two comma/slash-separated mobile numbers or STD-coded landlines (8–12 digits); customer phone validation remains mobile-only.

---

## 6. Data model
See **`SCHEMA.sql`**. Do not change tables without updating the schema file **and** adding a new migration. Never edit a migration that has been applied.

---

## 7. API surface (all JSON, all under `/api`)

Auth
- `POST /auth/setup` — only when `users` is empty; requires `SETUP_TOKEN`; creates the first admin; afterwards returns 404
- `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password`

Settings & admin (admin only unless noted)
- `GET /settings/theme` — **public** (login screen branding), `PUT /settings/theme`
- `GET/PUT /settings/general` (app name and invoice defaults)
- `GET/POST/PATCH /shops` (`GET` returns only accessible shops for shopkeepers, with public fields)
- `GET /shops/:id` — admin-only shop settings detail, including the current resolved shop image; lists return metadata only.
- `GET /brand-logos` (authenticated roles; all records including inactive, with `id`, `name`, `data_url`, `sort_order`, `active`, `created_at`), `POST/PATCH /brand-logos` (admin; 2–40 character names, PNG/JPEG/WebP data URLs ≤40 KB, max 7 active logos)
- `GET/POST/PATCH /users`, `POST /users/:id/reset-password`, `PUT /users/:id/shops`
- `GET/POST/PATCH /categories` and `/lens-names`: both roles can read active names, create and rename; admin can request all, hide/unhide and reorder. Names are trimmed, 2–40 characters, case-insensitively unique. Duplicate creates return the existing record; conflicting renames return 409.

Operations
- `GET /customers?q=&cursor=`, `POST /customers`, `GET /customers/:id` (with history), `PATCH /customers/:id`
- `GET /customers/:id/prescriptions`, `POST /customers/:id/prescriptions`
- `POST /sales` (idempotent, optional first payment)
- `GET /sales?shop=&q=&status=&from=&to=&cursor=`, `GET /sales/:id`
- `POST /sales/:id/payments` (idempotent)
- `POST /sales/:id/cancel` (admin), `POST /sales/:id/refund` (admin)
- `GET /reports/day?shop=&date=` (cash vs UPI totals, count, dues collected), `GET /reports/dues?shop=`
- `GET /export/:entity.csv` (admin; customers, sales, payments, prescriptions)

Conventions
- Success: JSON body. Errors: `{ "error": "message", "code": "SNAKE_CASE", "fields"?: {...} }` with correct status (400/401/403/404/409/422/500).
- Pagination: cursor-based, default 25, max 100. Always `LIMIT`. Never `SELECT *` on lists without a limit.
- Validate writes/queries and web forms with Zod from `shared/schemas.ts`; validation returns 422 `{error, code:"VALIDATION", fields}`. Forms show blur/submit errors and focus the first error. Stored-record reads stay permissive; PATCH validates only changed fields. Password change/reset requires confirmation and the target user's role policy.
- Use prepared statements with `.bind()` only. **No string-concatenated SQL.**

---

## 8. Authentication & security

- Login: **username + password**. Admin: min 10 chars. Shopkeeper: password **or numeric PIN of at least 6 digits** (admin chooses). Same hashing for both.
- Hash with **PBKDF2-SHA256 via WebCrypto**, per-user random salt, stored as `iterations:salt:hash`. Workers caps PBKDF2 at 100,000 iterations. **Free-plan CPU is tight: measure on the deployed Free plan** and choose the highest iteration count that never errors (record the number in this file). Compare hashes in constant time.
- Sessions: random 32-byte token → cookie; D1 stores only its **SHA-256 hash** in `sessions`. Cookie: `HttpOnly; Secure; SameSite=Strict; Path=/`, via `res.cookie(...)`. Expiry: admin 7 days, shopkeeper 30 days (sliding). Logout and "revoke all sessions" delete rows.
- Blaze's built-in `jwtAuth` / `bearerAuth` read the `Authorization` header, not cookies — **write custom `requireAuth` middleware** (cookie → hash → `sessions` row → user, check `active` and expiry → set `req.user`).
- `requireRole('admin')` and `requireShop(shopIdFrom)` guards. Check shop access on **every** route that touches shop data, including by-ID lookups.
- Login throttling in **D1** (`login_attempts`): 5 failures → 15-minute lock, per username and per IP. Do not use KV or Blaze's KV `rateLimit`.
- CSRF: `SameSite=Strict` + require `Content-Type: application/json` and an `X-Requested-With` header on all mutating requests.
- Security headers via Blaze security middleware (CSP, no framing, `nosniff`, `Referrer-Policy`).
- Error responses must never leak stack traces or SQL.
- Audit log (`audit_log`) records: login, failed login, sale create/cancel, payment, refund, any settings/user/shop/category change, password reset.
- Passwords/PINs are never logged or returned.

---

## 9. UX & design system (Apple-like, minimal)

> **UI.md is the visual source of truth and overrides this section where they differ** (tokens, shadows, status colors, font and corner options). Read it before any UI work.

**Principles:** one primary action per screen, few taps, big targets (≥ 44 px), no clutter, no jargon, forgiving inputs, instant feedback. Works one-handed on a phone and comfortably on a counter tablet/desktop.

**Visual language**
- System font stack (`-apple-system, BlinkMacSystemFont, "SF Pro", Inter, system-ui, sans-serif`); optional self-hosted Inter. No external font/CDN requests (app must work offline).
- Generous whitespace, 12–16 px radii, soft shadows, hairline separators, subtle blur on sticky bars.
- One accent color. Neutral greys for everything else. Red only for destructive/danger, green only for "paid".
- Segmented controls for Cash/UPI and Full/Advance; bottom sheets on mobile; sticky bottom action bar with the live **Total** and the primary button.
- Light + dark + auto. Respect `prefers-reduced-motion`. Smooth, short (≤ 200 ms) transitions.
- Visible focus states, labelled inputs, proper keyboard behavior, numeric keypads for numeric fields (`inputmode`).

**Theme tokens (CSS variables), all customizable in Settings**
`--accent`, `--accent-contrast`, `--radius`, `--bg`, `--surface`, `--text`, `--muted`, `--border`, `--danger`, `--success`, font family.
- Admin picks accent color, app name, logo, corner style (soft / round), font (system / Inter), default mode (auto / light / dark).
- Derive hover/tint/ring colors from the single accent with `color-mix()`. **Enforce a contrast check** (WCAG AA) and block unreadable accent choices.
- Theme is loaded from `GET /api/settings/theme` at startup and **cached in localStorage** to avoid a color flash.
- **Invoice branding is per shop**: logo, accent, header/footer text, paper format (5×7 portrait / A4 / thermal 80 mm).
- Shop logos are stored once as a **small base64 data URL in append-only D1 assets**. Browser resize: ≤300 px wide, aspect ratio/transparency retained, smallest chosen PNG/WebP, target <40 KiB, hard limit 150 KiB decoded bytes. Theme/brand limits are separate. No R2.

**Screens**
1. **Login** — branded, username + password/PIN.
2. **Home** — big **New sale** button, today's total for the active shop, **Dues** list (customers with balance), recent sales, search. Shop switcher only if the user has several shops.
3. **Sale wizard** (full-screen steps, back-safe, sticky total bar):
   1. Customer (search-as-you-type; inline "Add new" = name + phone)
   2. Items (inline category/lens comboboxes → price → quantity; GST percentage only for GST shops)
   3. Prescription (R/L grid, "last Rx", "copy R→L", "More" collapsed)
   4. Payment (Full / Advance segmented; Cash / UPI segmented; amount; QR for UPI)
   5. Done — invoice preview, **Print / Save PDF**, **Share invoice**, "New sale"
4. **Sale detail** — items, Rx, payments timeline, **Collect balance** button, Print.
5. **Customers** — list/search, customer detail with history, add Rx.
6. **Reports** — day summary (cash vs UPI), dues.
7. **Settings (admin only)** — Shops, Users, Branding/Theme, Backup/Export, Audit log.

Empty, loading (skeleton) and error states are required on every screen. Toasts for success; inline messages for validation.

---

## 10. Offline tolerance (keep it simple and safe)

Not a full offline-first sync. Required behavior:
- **PWA**: web manifest + service worker caching the app shell, so the app opens offline and can be installed. Never cache `/api` responses except the theme.
- **Draft persistence**: the sale wizard saves its draft to `localStorage` on every change and restores it after refresh/crash. Clear it after a successful save.
- **Idempotent save** with client-generated sale/payment UUIDs; on network failure show **"No connection — your sale is safe on this device"** with a **Retry** button. Retrying never duplicates.
- **No invoice number without the server.** If offline, the sale cannot be finalized; keep the draft and let the user retry when online.
- Show a small online/offline indicator.

---

## 11. Invoice & printing

- Render the invoice as a dedicated **print-optimised page/component** (print CSS, `@page` size from the shop's paper format: 5×7 portrait, A4 or thermal 80 mm). "Print / Save PDF" calls `window.print()`; the user saves as PDF from the dialog. No server PDF.
- Content: shop identity, conditional GSTIN/Tax Invoice, CANCELLED mark, invoice no/date, Billed by, customer, category + muted lens/legacy name, qty/rate/amount (tax only for GST), discounts/totals, payments/paid/balance, optional prescription and footer. No HSN. Received by is sale-detail-only.
- All values come from the **sale snapshot**, never live settings.
- Also produce a compact **thermal 80 mm** layout.
- Share invoice lazily loads jsPDF + embedded Inter TTF, draws a vector snapshot PDF (5X7 = 360×504 pt), then shares the file or downloads it with “PDF saved.” Cancellation is silent; no app-specific share link.

---

## 12. Coding conventions

- TypeScript `strict`. No `any` without a comment. Shared types come from Zod schemas.
- Small files, one responsibility. Route files only parse → authorize → call logic → respond.
- Dates: ISO strings in DB; helpers in `lib/` for IST and financial year. Never use `toLocaleString` for stored data.
- IDs: UUID v4 (`crypto.randomUUID()`).
- SQL: parameterised, explicit columns, indexes for every filter/sort used. Use `DB.batch` for multi-statement writes.
- UI: components are accessible, themeable (only token colors, never hard-coded hex), and mobile-first.
- No `console.log` of personal data. No dead code, no TODO left in finished phases.
- Commit-sized work: finish a phase fully (build + typecheck + tests green) before stopping.

### Testing minimum
- Unit tests (Vitest) for `money`, `gst`, `totals`, `rx`, invoice-number/FY helpers, UPI link builder.
- Include cases: GST on/off, inclusive/exclusive, IGST vs CGST/SGST, discount allocation, rounding, advance/balance math, overpayment rejection.
- A manual **permission test script** (documented curl/fetch checklist): shopkeeper → admin routes = 403; shopkeeper → other shop's sale = 403/404; no cookie = 401.

---

## 13. Agent workflow rules

1. Read this file and `SCHEMA.sql` first. Read the Blaze doc pages you need.
2. Implement **only the phase you were asked to**. Don't pre-build later phases.
3. Don't change scope, schema, or add dependencies without asking.
4. After each phase: run typecheck, build, tests; report what's done, what's deferred, and any assumption you made.
5. When something here is ambiguous or conflicts with reality (e.g. a Blaze API differs from the docs), **stop and ask** — don't guess silently.
6. Keep the checklist below updated.
7. **Git rules.** One short-lived branch per phase (`feat/p<N>-<name>`), small logical commits using Conventional Commits (`feat`, `fix`, `chore`, `refactor`, `test`, `docs`), merge to `main` with `--no-ff` only when typecheck, build and tests pass, then tag (`v0.<N>.0-p<N>`) and push. Use `git add` with explicit paths. Never commit secrets, `.dev.vars`, `.env`, database dumps or customer data. Never use `--force`. Never commit a failing build to `main`. Keep `CHANGELOG.md` updated with one line per phase.

## 14. Progress checklist

- [x] P1 Scaffold, schema, deploy skeleton
- [x] P2 Auth, sessions, roles
- [x] P3 Settings: shops, users, categories, theme, invoice settings
- [x] P4 Customers & prescriptions
- [x] P5 Sale wizard + totals/GST
- [x] P6 Payments, advance/balance, UPI QR
- [x] P7 Invoice, print/PDF, share
- [x] P8 Reports, PWA/offline, export, polish
- [x] P9 Security & production hardening pass
- [x] P10 UI redesign

**Recorded decisions**: PBKDF2 iterations = 100000 ; compatibility_date = 2026-10-11 ; Worker URL = not recorded
