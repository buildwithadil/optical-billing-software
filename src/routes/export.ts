import { BlazeError, Router } from "blazefw";
import type { Handler } from "blazefw";
import { requireAuth, requireRole } from "../middleware/auth";
import type { Env } from "../types";

type ExportEntity = "customers" | "sales" | "payments" | "prescriptions" | "audit";
type ExportRow = Record<string, unknown>;
const PAGE_SIZE = 250;

const definitions = {
  customers: {
    headers: ["id", "name", "phone", "alt_phone", "email", "address", "state_code", "dob", "notes", "created_at", "updated_at"],
    firstQuery: "SELECT id, name, phone, alt_phone, email, address, state_code, dob, notes, created_at, updated_at FROM customers ORDER BY created_at, id LIMIT ?",
    nextQuery: "SELECT id, name, phone, alt_phone, email, address, state_code, dob, notes, created_at, updated_at FROM customers WHERE (created_at > ? OR (created_at = ? AND id > ?)) ORDER BY created_at, id LIMIT ?"
  },
  sales: {
    headers: ["id", "shop_id", "customer_id", "invoice_no", "status", "fy", "seq", "subtotal_paise", "discount_paise", "taxable_paise", "cgst_paise", "sgst_paise", "igst_paise", "round_off_paise", "total_paise", "gst_applied", "tax_inclusive", "notes", "created_by", "created_at", "cancelled_at", "cancel_reason"],
    firstQuery: "SELECT id, shop_id, customer_id, invoice_no, status, fy, seq, subtotal_paise, discount_paise, taxable_paise, cgst_paise, sgst_paise, igst_paise, round_off_paise, total_paise, gst_applied, tax_inclusive, notes, created_by, created_at, cancelled_at, cancel_reason FROM sales ORDER BY created_at, id LIMIT ?",
    nextQuery: "SELECT id, shop_id, customer_id, invoice_no, status, fy, seq, subtotal_paise, discount_paise, taxable_paise, cgst_paise, sgst_paise, igst_paise, round_off_paise, total_paise, gst_applied, tax_inclusive, notes, created_by, created_at, cancelled_at, cancel_reason FROM sales WHERE (created_at > ? OR (created_at = ? AND id > ?)) ORDER BY created_at, id LIMIT ?"
  },
  payments: {
    headers: ["id", "sale_id", "kind", "method", "amount_paise", "upi_ref", "note", "received_by", "received_at"],
    firstQuery: "SELECT id, sale_id, kind, method, amount_paise, upi_ref, note, received_by, received_at FROM payments ORDER BY received_at, id LIMIT ?",
    nextQuery: "SELECT id, sale_id, kind, method, amount_paise, upi_ref, note, received_by, received_at FROM payments WHERE (received_at > ? OR (received_at = ? AND id > ?)) ORDER BY received_at, id LIMIT ?"
  },
  prescriptions: {
    headers: ["id", "customer_id", "rx_date", "r_sph", "r_cyl", "r_axis", "r_add", "l_sph", "l_cyl", "l_axis", "l_add", "pd_total", "r_pd", "l_pd", "r_prism", "r_base", "l_prism", "l_base", "r_va", "l_va", "purpose", "doctor_name", "notes", "created_by", "created_at"],
    firstQuery: "SELECT id, customer_id, rx_date, r_sph, r_cyl, r_axis, r_add, l_sph, l_cyl, l_axis, l_add, pd_total, r_pd, l_pd, r_prism, r_base, l_prism, l_base, r_va, l_va, purpose, doctor_name, notes, created_by, created_at FROM prescriptions ORDER BY created_at, id LIMIT ?",
    nextQuery: "SELECT id, customer_id, rx_date, r_sph, r_cyl, r_axis, r_add, l_sph, l_cyl, l_axis, l_add, pd_total, r_pd, l_pd, r_prism, r_base, l_prism, l_base, r_va, l_va, purpose, doctor_name, notes, created_by, created_at FROM prescriptions WHERE (created_at > ? OR (created_at = ? AND id > ?)) ORDER BY created_at, id LIMIT ?"
  },
  audit: {
    headers: ["id", "user_id", "shop_id", "action", "entity", "entity_id", "meta_json", "at"],
    firstQuery: "SELECT id, user_id, shop_id, action, entity, entity_id, meta_json, at FROM audit_log ORDER BY at, id LIMIT ?",
    nextQuery: "SELECT id, user_id, shop_id, action, entity, entity_id, meta_json, at FROM audit_log WHERE (at > ? OR (at = ? AND id > ?)) ORDER BY at, id LIMIT ?"
  }
} satisfies Record<ExportEntity, { headers: string[]; firstQuery: string; nextQuery: string }>;

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  const safe = /^[=+\-@]/u.test(text) ? `'${text}` : text;
  return /[",\r\n]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const exportCsv: Handler<Env> = async (req, res) => {
  const routeValue = req.params.entity ?? req.params["entity.csv"] ?? req.path.split("/").at(-1) ?? "";
  const entity = routeValue.replace(/\.csv$/u, "") as ExportEntity;
  if (!Object.prototype.hasOwnProperty.call(definitions, entity)) throw new BlazeError(404, "Export not found", { code: "EXPORT_NOT_FOUND" });
  const definition = definitions[entity];
  res.header("Content-Type", "text/csv; charset=utf-8").header("Content-Disposition", `attachment; filename=optical-pos-${entity}.csv`).stream(async (writable) => {
    const writer = writable.getWriter();
    const encoder = new TextEncoder();
    const write = async (line: string) => { await writer.write(encoder.encode(line)); };
    await write(`${definition.headers.join(",")}\r\n`);
    let cursor: { at: string; id: string } | null = null;
    for (;;) {
      const query = cursor ? definition.nextQuery : definition.firstQuery;
      let statement: D1PreparedStatement;
      if (cursor) statement = req.env.DB.prepare(query).bind(cursor.at, cursor.at, cursor.id, PAGE_SIZE);
      else statement = req.env.DB.prepare(query).bind(PAGE_SIZE);
      const page = await statement.all() as D1Result<ExportRow>;
      for (const row of page.results) await write(`${definition.headers.map((header) => csvCell(row[header])).join(",")}\r\n`);
      if (page.results.length < PAGE_SIZE) break;
      const last = page.results.at(-1);
       const timeColumn = entity === "payments" ? "received_at" : entity === "audit" ? "at" : "created_at";
      if (!last || typeof last[timeColumn] !== "string" || typeof last.id !== "string") break;
      cursor = { at: last[timeColumn] as string, id: last.id as string };
    }
    await writer.close();
  });
};

export function exportRouter(): Router<Env> {
  const router = new Router<Env>();
  router.get("/:entity.csv", requireAuth, requireRole("admin"), exportCsv);
  return router;
}
