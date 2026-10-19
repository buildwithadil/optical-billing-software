import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { api, apiResult, fixture, loginApi } from "./readiness-client.mjs";

await loginApi();
const shop = fixture.gst;
const baseSale = (id) => ({
  id,
  shop_id: shop.id,
  customer_id: fixture.customer.id,
  items: [{ category_name: "Frame", qty: 1, unit_price_paise: 10000, gst_rate_bp: 1800 }],
  discount: { type: "amount", amount_paise: 0 }
});

const parallel = await Promise.all(Array.from({ length: 20 }, () => api("POST", "/api/sales", baseSale(randomUUID()))));
assert.ok(parallel.every((sale) => sale.invoice_no), "Every parallel sale receives an invoice");
const sequences = parallel.map((sale) => sale.seq).sort((a, b) => a - b);
assert.equal(new Set(sequences).size, 20, "Parallel sales have unique sequences");
assert.equal(sequences.at(-1) - sequences[0], 19, "Parallel sequences are consecutive");

const duplicate = baseSale(randomUUID());
const retried = await Promise.all([api("POST", "/api/sales", duplicate), api("POST", "/api/sales", duplicate)]);
assert.deepEqual(retried.map((sale) => sale.invoice_no).sort(), [retried[0].invoice_no, retried[0].invoice_no].sort());
const listed = await api("GET", `/api/sales?shop=${shop.id}&q=${encodeURIComponent(retried[0].invoice_no)}`);
assert.equal(listed.sales.filter((sale) => sale.id === duplicate.id).length, 1, "Duplicate submit creates one sale");

const balanceSale = await api("POST", "/api/sales", {
  id: randomUUID(),
  shop_id: shop.id,
  customer_id: fixture.customer.id,
  items: [{ category_name: "Frame", qty: 1, unit_price_paise: 11800, gst_rate_bp: 1800 }],
  discount: { type: "amount", amount_paise: 0 },
  first_payment: { id: randomUUID(), method: "cash", amount_paise: 2000 }
});
const balanceAttempts = await Promise.all([
  apiResult("POST", `/api/sales/${balanceSale.id}/payments`, { id: randomUUID(), method: "cash", amount_paise: 9800 }),
  apiResult("POST", `/api/sales/${balanceSale.id}/payments`, { id: randomUUID(), method: "cash", amount_paise: 9800 })
]);
assert.deepEqual(balanceAttempts.map((result) => result.status).sort((left, right) => left - right), [201, 422], "Parallel balance payments allow exactly one winner");
assert.equal((await api("GET", `/api/sales/${balanceSale.id}`)).paid_paise, 11800, "Cached paid total matches one parallel balance winner");

console.log(JSON.stringify({ ok: true, parallelSales: 20, uniqueConsecutiveInvoices: true, duplicateRows: 1, parallelBalancePayments: [201, 422] }));
