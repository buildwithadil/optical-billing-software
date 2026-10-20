# Optical POS

Cloudflare Workers + Static Assets + D1 billing and customer-history application for optical shops. The app is INR-only, uses integer paise, and keeps invoice PDF generation in the browser.

## Requirements

- Node.js **26.0.0** (`.nvmrc`)
- npm and a Cloudflare account for remote deployment
- Wrangler is installed from the pinned `package-lock.json`; do not install it globally

## Local setup

```sh
npm ci
cp .dev.vars.example .dev.vars
# Edit .dev.vars and set a private SETUP_TOKEN.
npm run db:migrate:local
npm run dev
```

Open the Wrangler URL shown in the terminal. The first setup creates the initial admin only while `users` is empty. Do not commit `.dev.vars` or local D1 state. `scripts/dev-only/seed.sql` and `scripts/dev-only/seed-auth.sql` are disposable local fixtures only; never run them against a production database.

### Migration history

Migrations are append-only and are applied in order by Wrangler:

1. `0001_init.sql` — initial schema
2. `0002_phase8_indexes.sql` — phase-8 indexes
3. `0003_final_fixes.sql` — final schema fixes
4. `0004_invoice_v2.sql` — invoice snapshots, delivery dates and brand-logo support
5. `0005_phone2.sql` — optional second shop phone
6. `0006_perf.sql` — bounded sales/payment indexes, cached `sales.paid_paise` backfill, and the active-unpaid partial index
7. `0007_logo_assets.sql` — append-only shop logos, existing-shop logo backfill, and immutable asset references for new sale snapshots
8. `0008_customer_search.sql` — normalized name/phone search tokens backfilled for prefix/range searches

There is no `0009` migration for catalog/logo removal or billed-by selection. Those
flows use guarded existing records, immutable invoice snapshots, and the existing
schema. New sale requests may include a validated `billed_by_user_id`; the server
stores only the selected display name in the sale snapshot while keeping the
authenticated user as the audit actor.

The performance migration is safe for existing local data: it backfills `paid_paise` from the append-only payment ledger and does not alter invoice totals or payment rows.

Shop logos live once in `shop_logo_assets`. New invoices keep the selected `logo_asset_id`, and sale detail resolves it as `shop_logo_data_url` outside the snapshot; offline sale/invoice caches retain that field. Legacy invoices with embedded images still render. Changing/removing a shop logo never changes an earlier invoice. Sales and customer-history lists contain no snapshots or image bytes; shop lists contain metadata only (the admin detail endpoint resolves the image). Migration assets have a null hash because D1 SQL has no SHA-256 function; identical uploads also compare those legacy bytes before inserting. New assets use WebCrypto SHA-256 and a unique hash index.

Customer search uses `customer_search_tokens`: name words are matched by token-prefix ranges, phone searches use digit prefixes and exact four-digit last-four tokens, and multiple name words intersect. Customer create/edit rewrites tokens in the same D1 batch as the customer row. Sales keeps name/phone/invoice scope; Home keeps name/invoice scope. See [`docs/CUSTOMER_SEARCH.md`](docs/CUSTOMER_SEARCH.md) for the measured pre-index plan and scan baseline.

Shop uploads are resized in the browser to at most **300 px wide**, preserving aspect ratio and transparency. The smallest chosen PNG/WebP candidate targets **under 40 KiB**; the hard limit is **150 KiB of decoded image bytes** (not base64 text). Invalid/oversize selections show inline feedback and a toast without replacing the previous logo. Theme and brand-logo limits are unchanged. Assets are append-only, so each distinct logo revision costs storage once; clearing a shop logo does not delete an old invoice's asset. See [`docs/LOGO_STORAGE.md`](docs/LOGO_STORAGE.md) for before/after measurements and local reproduction commands.

## Checks

Run the repository's test command offline:

```sh
npm test
npm run typecheck
npm run build
```

`npm run build` produces the web assets and performs a Wrangler dry-run. The final audit and repeatable local readiness commands are documented in [`docs/PRODUCTION_READINESS.md`](docs/PRODUCTION_READINESS.md).

For a clean Linux build and the full fresh/upgraded disposable-local release gate,
use the pinned Node/Docker/Make workflow:

```sh
make install
make test
make typecheck
make build
make release-local
```

`make release-local` never targets a remote database. It removes its temporary
state on exit and reports missing PDF/QR parser modules as gaps. The separate
inventory and production reset procedure is [`docs/DATA_RESET_PLAN.md`](docs/DATA_RESET_PLAN.md);
it was not executed for this handover.

## Remote deployment

Perform the checks above and take a private backup before changing a remote schema.

```sh
npx --no-install wrangler login
npm run db:migrate:remote
npx --no-install wrangler secret put SETUP_TOKEN
npm run deploy
```

Open the deployed Worker, create the first admin, then rotate or delete the one-time setup secret:

```sh
npx --no-install wrangler secret delete SETUP_TOKEN
```

`wrangler.toml` identifies the D1 binding and production database. Review the account, database ID, custom domain, and intended Cloudflare plan before running remote commands. No remote migration, seed, or deployment is implied by the local audit evidence.

## Operations

- **Add a shop:** sign in as an admin and use Settings → Shops. Configure the shop identity, contact numbers, invoice prefix/format, paper format, tax/GST settings, UPI VPA, and user assignments; create a test invoice and read the snapshot back before use.
- **Export:** an admin can use Settings → Backup/Export or the paged `/api/export/{customers|sales|payments|prescriptions}.csv` endpoints. CSV is a business extract, not a full database backup.
- **Full backup:** an authorized owner should export SQL privately before migrations and retain the release, migration, and row-count metadata. Use `npx --no-install wrangler d1 export DB --remote --output=<private-dump.sql>` only after confirming the command and target database with `wrangler d1 export --help`.
- **Restore rehearsal:** restore a full dump into a separate empty recovery D1 database with `npx --no-install wrangler d1 execute <recovery-database> --remote --file=<private-dump.sql>`; do not apply application migrations before importing a full dump. Compare counts, foreign keys, invoice counters, snapshots, and money totals, then revoke restored sessions.
- **Lost admin:** there is no public reset endpoint. Do not improvise production SQL or reuse a setup token. Escalate to the authorized owner, preserve a private backup/audit trail, and use the Cloudflare-controlled recovery procedure for the account.

## Measure on a staging Worker

`DEBUG_D1_META` is off by default and is not in `wrangler.toml`. When it is exactly `1`, only an authenticated admin receives `X-D1-Rows-Read` and `X-D1-Rows-Written`; shopkeepers and normal requests do not expose these headers. Never enable this on a public production Worker.

1. Create a **separate staging Worker and separate staging D1 database** in the Cloudflare dashboard or with Wrangler. Confirm both names/IDs before continuing.
2. Apply migrations to **STAGING only**, deploy the current checkout to the staging Worker, and pass the flag for that deployment without changing `wrangler.toml`:

   ```sh
   npx --no-install wrangler d1 migrations apply <STAGING_DB> --remote
   npx --no-install wrangler deploy --name <STAGING_WORKER> --var DEBUG_D1_META:1
   ```

3. Load synthetic data into the staging database only. Do not run the local `scripts/dev-only/` fixtures against production; use an owner-approved staging-only loader and verify the D1 database ID first.
4. Run the allow-listed probe against the staging Worker. The URL host must appear exactly in `D1_MEASURE_ALLOWED_HOSTS`; the script refuses every other host and never prints credentials:

   ```sh
   D1_MEASURE_URL=https://<STAGING_WORKER>.<ACCOUNT_SUBDOMAIN>.workers.dev \
   D1_MEASURE_ALLOWED_HOSTS=<STAGING_WORKER>.<ACCOUNT_SUBDOMAIN>.workers.dev \
   D1_MEASURE_USERNAME=<synthetic-admin> \
   D1_MEASURE_PASSWORD=<synthetic-admin-password> \
   D1_MEASURE_SHOP_ID=<staging-shop-id> \
   node scripts/measure-d1-search.mjs
   ```

Record the returned headers and Cloudflare request/CPU/D1 analytics privately. Do not use a remote database from local readiness commands. Disable/delete the staging resources or remove the debug deployment after measurement.

## Recover a lost admin password

Use the same PBKDF2-SHA-256 settings as the app; the utility does not access any database and does not echo the password:

```sh
node scripts/make-password-hash.mjs
```

Type the password when prompted. In the Cloudflare dashboard D1 console, after confirming the database and username, run the generated value as a bound/quoted SQL literal:

```sql
UPDATE users SET password_hash = '<PASTE_GENERATED_HASH>' WHERE username = '<ADMIN_USERNAME>';
DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = '<ADMIN_USERNAME>');
```

Use this only with authorized owner access, retain a private audit record, and keep two separate admin accounts so one can recover the other. Never commit the hash/password or use an unverified database target.

## Scope and safety

Read [`docs/AGENT.md`](docs/AGENT.md) before changing schema or routes. The application does not provide inventory, payment-gateway confirmation, customer login, multi-currency, or server-side PDF generation. Review [`docs/PRODUCTION_READINESS.md`](docs/PRODUCTION_READINESS.md) and [`docs/CAPACITY.md`](docs/CAPACITY.md) for the evidence, open owner checks, and local capacity limits.
