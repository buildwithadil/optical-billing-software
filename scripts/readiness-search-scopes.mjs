import assert from "node:assert/strict";
import { api, fixture, loginApi } from "./readiness-client.mjs";

await loginApi();
const shop = fixture.gst;
const invoiceShop = fixture.plain;
const phone = fixture.customer.phone;
const name = fixture.customer.name;
const invoice = fixture.plainSale.invoice_no;

async function sales(query, match, targetShop = shop) {
  const suffix = `shop=${targetShop.id}&q=${encodeURIComponent(query)}${match ? `&match=${match}` : ""}`;
  return (await api("GET", `/api/sales?${suffix}`)).sales;
}

assert.ok((await sales(name)).some((sale) => sale.customer_name === name), "Sales name search");
assert.ok((await sales(phone)).some((sale) => sale.customer_phone === phone), "Sales phone search");
assert.ok((await sales(invoice, undefined, invoiceShop)).some((sale) => sale.invoice_no === invoice), "Sales invoice search");
assert.ok((await sales(name, "name_invoice")).some((sale) => sale.customer_name === name), "Home name search");
assert.ok((await sales(invoice, "name_invoice", invoiceShop)).some((sale) => sale.invoice_no === invoice), "Home invoice search");
assert.equal((await sales(phone, "name_invoice")).length, 0, "Home must not search phone");

console.log(JSON.stringify({ ok: true, sales: ["name", "phone", "invoice"], home: ["name", "invoice"], homePhoneExcluded: true }));
