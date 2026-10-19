// LOCAL-ONLY measurement. Reads one disposable SQLite file; never connects to a Worker.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

const path = process.env.CUSTOMER_SEARCH_DB ?? process.argv[2];
assert.ok(path, "CUSTOMER_SEARCH_DB=/path/to/local.sqlite or pass a local SQLite path");
const db = new DatabaseSync(path, { readOnly: true });
const count = (sql) => db.prepare(sql).get().count;
const plan = (sql, bindings = []) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...bindings);
const sales = count("SELECT COUNT(*) AS count FROM sales");
const customers = count("SELECT COUNT(*) AS count FROM customers");
const shop = db.prepare("SELECT shop_id AS id FROM sales ORDER BY shop_id LIMIT 1").get().id;

const customerList = `SELECT id FROM customers
  WHERE name LIKE '%Family%' COLLATE NOCASE OR phone LIKE '%900000%'
  ORDER BY created_at DESC, id DESC LIMIT 26`;
const customerPicker = `SELECT id FROM customers
  WHERE name LIKE '%Family%' COLLATE NOCASE OR phone LIKE '%900000%'
  LIMIT 20`;
const salesCustomerLookup = `SELECT id FROM customers
  WHERE name LIKE '%Family%' COLLATE NOCASE OR phone LIKE '%900000%'
  LIMIT 5000`;
const salesPage = `SELECT s.id, s.customer_id, s.invoice_no, s.created_at
  FROM sales AS s
  WHERE s.shop_id = '${String(shop).replaceAll("'", "''")}'
    AND s.customer_id IN (SELECT value FROM json_each('["synthetic-customer"]'))
  ORDER BY s.created_at DESC, s.id DESC LIMIT 26`;

const result = {
  ok: true,
  phase: "baseline-before-0008",
  database: { sales, customers, shop },
  queries: {
    customerList: {
      purpose: "Customers page / customer picker equivalent",
      plan: plan(customerList),
      approximateRowsScanned: customers,
      reason: "Leading-wildcard name/phone predicates force a customer-table/index scan"
    },
    customerPicker: {
      purpose: "Sale customer picker",
      plan: plan(customerPicker),
      approximateRowsScanned: customers,
      reason: "Same leading-wildcard predicates, with LIMIT applied after the scan"
    },
    salesPageNameAndPhoneCustomerLookup: {
      purpose: "Sales page name/phone prelookup",
      plan: plan(salesCustomerLookup),
      approximateRowsScanned: customers,
      reason: "matchingCustomerIds scans customers before the bounded sales query"
    },
    salesPageSalesLookup: {
      purpose: "Sales page bounded sale lookup after customer IDs",
      plan: plan(salesPage),
      approximateRowsScanned: Math.ceil(sales / 2),
      reason: "The existing sales index is constrained by shop_id but not customer_id"
    }
  },
  method: "Approximate rows are table/index rows examined at the 50k/20k fixture scale, not Cloudflare D1 meta.rows_read. Plans are SQLite EXPLAIN QUERY PLAN from the supplied local DB."
};
if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'customer_search_tokens'").get()) {
  const tokenName = `WITH name_match AS (
    SELECT customer_id FROM customer_search_tokens
    WHERE kind = 'name' AND token >= 'family' AND token < 'family' || char(0xFFFF)
    GROUP BY customer_id
  ) SELECT c.id FROM customers AS c INNER JOIN name_match ON name_match.customer_id = c.id
    ORDER BY c.created_at DESC, c.id DESC LIMIT 26`;
  const tokenPhone = `WITH phone_match AS (
    SELECT customer_id FROM customer_search_tokens
    WHERE (kind = 'phone' OR kind = 'phone_last4') AND token >= '0123' AND token < '0123' || char(0xFFFF)
    GROUP BY customer_id
  ) SELECT c.id FROM customers AS c INNER JOIN phone_match ON phone_match.customer_id = c.id LIMIT 20`;
  result.after0008 = {
    customerNamePrefix: { plan: plan(tokenName), approximateTokenRows: count("SELECT COUNT(*) AS count FROM customer_search_tokens WHERE kind = 'name' AND token >= 'family' AND token < 'family' || char(0xFFFF)"), returnedCustomers: count("SELECT COUNT(*) AS count FROM (" + tokenName + ")") },
    customerPhoneLast4: { plan: plan(tokenPhone), approximateTokenRows: count("SELECT COUNT(*) AS count FROM customer_search_tokens WHERE (kind = 'phone' OR kind = 'phone_last4') AND token >= '0123' AND token < '0123' || char(0xFFFF)"), returnedCustomers: count("SELECT COUNT(*) AS count FROM (" + tokenPhone + ")") },
    salesPageNameLookup: { plan: plan(`WITH name_match AS (
      SELECT customer_id FROM customer_search_tokens
      WHERE kind = 'name' AND token >= 'family' AND token < 'family' || char(0xFFFF)
      GROUP BY customer_id
    ) SELECT s.id FROM sales AS s INDEXED BY idx_sales_customer
      WHERE s.shop_id = ? AND s.customer_id IN (SELECT customer_id FROM name_match)
      ORDER BY s.created_at DESC, s.id DESC LIMIT 26`, [shop]), approximateSaleMatches: count("SELECT COUNT(*) AS count FROM sales AS s WHERE s.shop_id = ? AND s.customer_id IN (SELECT customer_id FROM customer_search_tokens WHERE kind = 'name' AND token >= 'family' AND token < 'family' || char(0xFFFF))", shop) },
    acceptance: "No customer-table SCAN; token primary-key range SEARCH; rows are token-range matches plus customer join/order work."
  };
  result.phase = "before-and-after-0008";
}
console.log(JSON.stringify(result, null, 2));
db.close();
