import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const dbPath = process.env.RECONCILE_DB_PATH ?? process.argv[2];
assert.ok(dbPath, "Usage: RECONCILE_DB_PATH=/path/to/local.sqlite node scripts/reconcile-paid.mjs");

const sql = `
SELECT s.id, s.shop_id, s.invoice_no, s.status, s.total_paise, s.paid_paise,
       COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN -p.amount_paise ELSE p.amount_paise END), 0) AS ledger_paid_paise
FROM sales AS s
LEFT JOIN payments AS p ON p.sale_id = s.id
GROUP BY s.id, s.shop_id, s.invoice_no, s.status, s.total_paise, s.paid_paise
HAVING s.paid_paise <> ledger_paid_paise
ORDER BY s.created_at, s.id;
`;
// Wrangler's local D1 files can be in WAL mode; sqlite3's OS-level -readonly
// flag cannot open those files on every platform. query_only prevents every
// SQL write while still allowing a consistent read of the local path.
const { stdout } = await execFileAsync("sqlite3", ["-cmd", "PRAGMA query_only = ON", "-json", dbPath, sql], { maxBuffer: 16 * 1024 * 1024 });
const mismatches = stdout.trim() ? JSON.parse(stdout) : [];
assert.ok(Array.isArray(mismatches), "sqlite3 returned an unexpected result");
console.log(JSON.stringify({ ok: mismatches.length === 0, checked: "all sales", mismatch_count: mismatches.length, mismatches }, null, 2));
if (mismatches.length) process.exitCode = 1;
