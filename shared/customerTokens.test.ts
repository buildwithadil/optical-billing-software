import { describe, expect, test } from "vitest";
// @ts-expect-error Node 26 built-in used only by this Vitest parity test; the app has no Node type dependency.
import { DatabaseSync } from "node:sqlite";
// @ts-expect-error Node 26 built-in used only by this Vitest parity test; the app has no Node type dependency.
import { readFileSync } from "node:fs";
import { customerNameTokens, customerPhoneDigits, customerSearchTokens, parseCustomerSearch } from "./customerTokens";

describe("customer search tokens", () => {
  test("splits punctuation and lowercases awkward names", () => {
    expect(customerNameTokens("D'Souza Mary-Ann 2nd")).toEqual(["d", "souza", "mary", "ann", "2nd"]);
    expect(customerPhoneDigits("+91 (90000)-00123")).toBe("919000000123");
  });

  test("creates full/last-four phone and word tokens without duplicates", () => {
    expect(customerSearchTokens({ name: "Mary-Ann D'Souza", phone: "9000000123", alt_phone: "020-4000-0123" })).toEqual([
      { token: "0123", kind: "phone_last4" },
      { token: "02040000123", kind: "phone" },
      { token: "9000000123", kind: "phone" },
      { token: "ann", kind: "name" },
      { token: "d", kind: "name" },
      { token: "mary", kind: "name" },
      { token: "souza", kind: "name" }
    ]);
  });

  test("parses name words, phone prefixes, last-four and minimums", () => {
    expect(parseCustomerSearch("Mary ann")).toEqual({ namePrefixes: ["mary", "ann"], phonePrefixes: [], phoneLast4: [], valid: true });
    expect(parseCustomerSearch("900-000")).toEqual({ namePrefixes: [], phonePrefixes: ["900000"], phoneLast4: [], valid: true });
    expect(parseCustomerSearch("0123")).toEqual({ namePrefixes: [], phonePrefixes: ["0123"], phoneLast4: ["0123"], valid: true });
    expect(parseCustomerSearch("a").valid).toBe(false);
    expect(parseCustomerSearch("12").valid).toBe(false);
  });

  test("migration SQL backfill has parity for names, phones and awkward punctuation", () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_phase8_indexes.sql", "0003_final_fixes.sql", "0004_invoice_v2.sql", "0005_phone2.sql", "0006_perf.sql", "0007_logo_assets.sql"]) {
      db.exec(readFileSync(new URL(`../migrations/${name}`, (import.meta as ImportMeta & { url: string }).url), "utf8"));
    }
    db.prepare("INSERT INTO customers (id, name, phone, alt_phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run("awkward", "D'Souza Mary-Ann", "+91 (90000)-00123", "020-4000-0123", "2026-01-01", "2026-01-01");
    db.exec(readFileSync(new URL("../migrations/0008_customer_search.sql", (import.meta as ImportMeta & { url: string }).url), "utf8"));
    const sqlTokens = db.prepare("SELECT token, kind FROM customer_search_tokens WHERE customer_id = ? ORDER BY token, kind").all("awkward");
    expect(sqlTokens).toEqual(customerSearchTokens({ name: "D'Souza Mary-Ann", phone: "+91 (90000)-00123", alt_phone: "020-4000-0123" }));
    db.close();
  });
});
