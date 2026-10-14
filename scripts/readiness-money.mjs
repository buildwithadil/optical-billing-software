// Independent oracle: no imports from the app's shared math/tax implementation.
import assert from "node:assert/strict";
import { api, fixture, loginApi } from "./readiness-client.mjs";
await loginApi();
let seed = 1729n;
const random = (max) => Number((seed = (seed * 48271n) % 2147483647n) % BigInt(max));
const rounded = (n, d) => (n * 2n + d) / (2n * d);
let comparisons = 0;
for (let index = 0; index < 10; index++) {
  const inclusive = index % 2 === 0, taxable = index % 3 !== 0, interstate = index % 4 === 0;
  const shop = taxable ? fixture.gst : fixture.plain;
  await api("PATCH", "/api/shops", { id: shop.id, tax_inclusive: inclusive });
  await api("PATCH", `/api/customers/${fixture.customer.id}`, { state_code: interstate ? "29" : "27" });
  const items = Array.from({ length: 2 + random(3) }, () => ({ category_name: "Frame", name: "Independent money case", qty: 1 + random(4), unit_price_paise: 101 + random(900000), ...(taxable ? { gst_rate_bp: random(5001), hsn: "9003" } : {}) }));
  const grosses = items.map((item) => BigInt(item.qty) * BigInt(item.unit_price_paise));
  const subtotal = grosses.reduce((a, b) => a + b, 0n);
  const discount = index % 2 ? { type: "percent", percent_bp: random(4001) } : { type: "amount", amount_paise: random(1001) };
  const deduction = discount.type === "amount" ? BigInt(discount.amount_paise) : rounded(subtotal * BigInt(discount.percent_bp), 10000n);
  const allocated = grosses.map((gross, order) => ({ order, amount: gross * deduction / subtotal, remainder: gross * deduction % subtotal }));
  let remaining = deduction - allocated.reduce((sum, entry) => sum + entry.amount, 0n);
  const ranked = [...allocated].sort((a, b) => Number(b.remainder - a.remainder) || a.order - b.order);
  for (const entry of ranked) if (remaining-- > 0n) entry.amount++;
  const expectedLines = items.map((item, order) => {
    const net = grosses[order] - allocated[order].amount, rate = BigInt(item.gst_rate_bp ?? 0);
    const base = inclusive && taxable ? rounded(net * 10000n, 10000n + rate) : net;
    const tax = !taxable ? 0n : inclusive ? net - base : rounded(base * rate, 10000n);
    return { gross_paise: grosses[order], discount_paise: allocated[order].amount, taxable_paise: base, tax_paise: tax, line_total_paise: base + tax, cgst_paise: interstate ? 0n : tax / 2n, sgst_paise: interstate ? 0n : tax - tax / 2n, igst_paise: interstate ? tax : 0n };
  });
  const sum = (key) => expectedLines.reduce((total, line) => total + line[key], 0n);
  const beforeRound = sum("line_total_paise"), total = rounded(beforeRound, 100n) * 100n;
  const expected = { subtotal_paise: subtotal, discount_paise: deduction, taxable_paise: sum("taxable_paise"), cgst_paise: sum("cgst_paise"), sgst_paise: sum("sgst_paise"), igst_paise: sum("igst_paise"), total_paise: total, round_off_paise: total - beforeRound };
  const sale = await api("POST", "/api/sales", { id: crypto.randomUUID(), shop_id: shop.id, customer_id: fixture.customer.id, items, discount });
  for (const [key, value] of Object.entries(expected)) { assert.equal(sale[key], Number(value), `sale ${index}: ${key}`); comparisons++; }
  for (const [order, line] of expectedLines.entries()) for (const key of ["gross_paise", "discount_paise", "taxable_paise", "tax_paise", "line_total_paise"]) { assert.equal(sale.items[order][key], Number(line[key]), `line ${order}: ${key}`); comparisons++; }
}
await api("PATCH", "/api/shops", { id: fixture.gst.id, tax_inclusive: true });
await api("PATCH", `/api/customers/${fixture.customer.id}`, { state_code: "27" });
console.log(JSON.stringify({ ok: true, sales: 10, comparisons, seed: 1729, modes: ["inclusive", "exclusive", "non-GST", "interstate", "multi-line amount/percent allocation"] }));
