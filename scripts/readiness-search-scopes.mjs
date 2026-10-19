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

const awkward = await api("POST", "/api/customers", { name: "D'Souza Mary-Ann", phone: "9000000123", alt_phone: "9111110123" });
async function customers(query) { return (await api("GET", `/api/customers?q=${encodeURIComponent(query)}&limit=25`)).customers; }
for (const query of ["d", "souza", "mary", "mary ann", "900", "0123", "MARY-ANN"]) {
  assert.ok((await customers(query)).some((customer) => customer.id === awkward.id), `Customer token search: ${query}`);
}
assert.equal((await customers("a")).some((customer) => customer.id === awkward.id), false, "One-letter search is below minimum");
await api("PATCH", `/api/customers/${awkward.id}`, { name: "Mary Jane", phone: "9111111234", alt_phone: null });
assert.ok((await customers("mary")).some((customer) => customer.id === awkward.id), "Edited customer name token");
assert.equal((await customers("souza")).some((customer) => customer.id === awkward.id), false, "Edited customer removes old name token");
assert.ok((await customers("1234")).some((customer) => customer.id === awkward.id), "Edited customer phone token");
assert.equal((await customers("0123")).some((customer) => customer.id === awkward.id), false, "Edited customer removes old phone token");
assert.ok((await sales(phone.slice(0, 3))).some((sale) => sale.customer_phone === phone), "Sales phone prefix search");
assert.ok((await sales(phone.slice(-4))).some((sale) => sale.customer_phone === phone), "Sales phone last-four search");
assert.equal((await sales(phone.slice(0, 3), "name_invoice")).length, 0, "Home excludes phone prefix");

console.log(JSON.stringify({ ok: true, sales: ["name", "phone-prefix", "phone-last4", "invoice"], home: ["name", "invoice"], homePhoneExcluded: true, customerTokens: true, editedTokens: true }));
