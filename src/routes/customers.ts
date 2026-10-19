import { BlazeError, Router } from "blazefw";
import type { Handler } from "blazefw";
import {
  customerCreateSchema,
  customerListQuerySchema,
  customerPatchSchema,
  prescriptionInputSchema
} from "../../shared/schemas";
import { normalizePrescription } from "../../shared/rx";
import { paymentSummary } from "../../shared/payments";
import { requireAuth } from "../middleware/auth";
import { auditStatement } from "../lib/audit";
import { getAuthenticatedUser } from "../lib/session";
import { parseJson, parseQuery } from "../lib/http";
import type { Env } from "../types";

interface CustomerRow {
  id: string;
  name: string;
  phone: string;
  alt_phone: string | null;
  email: string | null;
  address: string | null;
  state_code: string | null;
  dob: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface SaleSummaryRow {
  id: string;
  invoice_no: string;
  shop_id: string;
  shop_name: string;
  status: "active" | "cancelled";
  total_paise: number;
  paid_paise: number;
  delivery_date: string | null;
  created_at: string;
}

interface SaleSummaryBaseRow extends Omit<SaleSummaryRow, "paid_paise"> {}

interface PrescriptionRow {
  id: string;
  customer_id: string;
  rx_date: string;
  r_sph: number;
  r_cyl: number;
  r_axis: number | null;
  r_add: number;
  l_sph: number;
  l_cyl: number;
  l_axis: number | null;
  l_add: number;
  pd_total: number | null;
  r_pd: number | null;
  l_pd: number | null;
  r_prism: string | null;
  r_base: string | null;
  l_prism: string | null;
  l_base: string | null;
  r_va: string | null;
  l_va: string | null;
  purpose: string | null;
  doctor_name: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
}

function encodeCursor(createdAt: string, id: string): string {
  const value = JSON.stringify({ created_at: createdAt, id });
  return btoa(value).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function decodeCursor(value: string): { created_at: string; id: string } {
  try {
    const padded = value.replaceAll("-", "+").replaceAll("_", "/").padEnd(value.length + ((4 - (value.length % 4)) % 4), "=");
    const parsed: unknown = JSON.parse(atob(padded));
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof (parsed as { created_at?: unknown }).created_at !== "string" ||
      typeof (parsed as { id?: unknown }).id !== "string"
    ) {
      throw new Error("Invalid cursor");
    }
    return parsed as { created_at: string; id: string };
  } catch {
    throw new BlazeError(400, "Invalid cursor", { code: "INVALID_CURSOR" });
  }
}

function escapeLike(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function customerResponse(row: CustomerRow): CustomerRow {
  return row;
}

function prescriptionResponse(row: PrescriptionRow): PrescriptionRow {
  return row;
}

async function findCustomer(env: Env, id: string): Promise<CustomerRow | null> {
  return env.DB.prepare("SELECT id, name, phone, alt_phone, email, address, state_code, dob, notes, created_at, updated_at FROM customers WHERE id = ?").bind(id).first<CustomerRow>();
}

async function findPrescription(env: Env, id: string): Promise<PrescriptionRow | null> {
  return env.DB.prepare(
    `SELECT id, customer_id, rx_date, r_sph, r_cyl, r_axis, r_add, l_sph, l_cyl, l_axis, l_add,
            pd_total, r_pd, l_pd, r_prism, r_base, l_prism, l_base, r_va, l_va, purpose,
            doctor_name, notes, created_by, created_at
     FROM prescriptions WHERE id = ?`
  ).bind(id).first<PrescriptionRow>();
}

async function listCustomerRows(env: Env, query: string, cursor: { created_at: string; id: string } | null, limit: number): Promise<CustomerRow[]> {
  const amount = limit + 1;
  const search = escapeLike(query);

  if (query && cursor) {
    return (await env.DB
      .prepare(
         `SELECT id, name, phone, alt_phone, email, address, state_code, dob, notes, created_at, updated_at
         FROM customers
         WHERE (name LIKE ? COLLATE NOCASE ESCAPE '\\' OR phone LIKE ? ESCAPE '\\')
           AND (created_at < ? OR (created_at = ? AND id < ?))
         ORDER BY created_at DESC, id DESC
         LIMIT ?`
      )
      .bind(`%${search}%`, `%${search}%`, cursor.created_at, cursor.created_at, cursor.id, amount)
      .all<CustomerRow>()).results;
  }

  if (query) {
    return (await env.DB
      .prepare(
         `SELECT id, name, phone, alt_phone, email, address, state_code, dob, notes, created_at, updated_at
         FROM customers
         WHERE name LIKE ? COLLATE NOCASE ESCAPE '\\' OR phone LIKE ? ESCAPE '\\'
         ORDER BY created_at DESC, id DESC
         LIMIT ?`
      )
      .bind(`%${search}%`, `%${search}%`, amount)
      .all<CustomerRow>()).results;
  }

  if (cursor) {
    return (await env.DB
      .prepare(
       `SELECT id, name, phone, alt_phone, email, address, state_code, dob, notes, created_at, updated_at
         FROM customers
         WHERE created_at < ? OR (created_at = ? AND id < ?)
         ORDER BY created_at DESC, id DESC
         LIMIT ?`
      )
      .bind(cursor.created_at, cursor.created_at, cursor.id, amount)
      .all<CustomerRow>()).results;
  }

  return (await env.DB
    .prepare(
      `SELECT id, name, phone, alt_phone, email, address, state_code, dob, notes, created_at, updated_at
       FROM customers
       ORDER BY created_at DESC, id DESC
       LIMIT ?`
    )
    .bind(amount)
    .all<CustomerRow>()).results;
}

const listCustomers: Handler<Env> = async (req, res) => {
  const parsed = parseQuery(req, customerListQuerySchema);
  const query = parsed.q ?? "";
  const limit = parsed.limit ?? 25;
  const cursor = parsed.cursor ? decodeCursor(parsed.cursor) : null;
  const rows = await listCustomerRows(req.env, query, cursor, limit);
  const hasNext = rows.length > limit;
  const page = hasNext ? rows.slice(0, limit) : rows;
  const last = page.at(-1);

  res.json({
    customers: page.map(customerResponse),
    next_cursor: hasNext && last ? encodeCursor(last.created_at, last.id) : null
  });
};

const createCustomer: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const input = await parseJson(req, customerCreateSchema);
  const id = crypto.randomUUID();
  const at = new Date().toISOString();

  await req.env.DB.batch([
    req.env.DB
      .prepare(
        `INSERT INTO customers
         (id, name, phone, alt_phone, email, address, state_code, dob, notes, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, input.name, input.phone, input.alt_phone ?? null, input.email ?? null, input.address ?? null, input.state_code ?? null, input.dob ?? null, input.notes ?? null, actor.id, at, at),
    auditStatement(req.env, {
      userId: actor.id,
      action: "customer.create",
      entity: "customers",
      entityId: id,
      metadata: { name: input.name, phone: input.phone },
      at
    })
  ]);

  const customer = await findCustomer(req.env, id);
  res.status(201).json(customer ? customerResponse(customer) : { id });
};

const getCustomer: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const customer = await findCustomer(req.env, req.params.id);
  if (!customer) throw new BlazeError(404, "Customer not found", { code: "CUSTOMER_NOT_FOUND" });

  const parsed = parseQuery(req, customerListQuerySchema);
  const cursor = parsed.cursor ? decodeCursor(parsed.cursor) : null;
  const accessClause = actor.role === "shopkeeper"
    ? " AND EXISTS (SELECT 1 FROM user_shops AS customer_access WHERE customer_access.user_id = ? AND customer_access.shop_id = s.shop_id)"
    : "";
  const salesBindings: unknown[] = [customer.id];
  if (actor.role === "shopkeeper") salesBindings.push(actor.id);
  if (cursor) salesBindings.push(cursor.created_at, cursor.created_at, cursor.id);
  salesBindings.push(26);
  const [sales, totals, prescriptions] = await Promise.all([
    req.env.DB.prepare(
      `SELECT s.id, s.invoice_no, s.shop_id, sh.name AS shop_name, s.status, s.total_paise, s.delivery_date, s.created_at
       FROM sales AS s
       INNER JOIN shops AS sh ON sh.id = s.shop_id
       WHERE s.customer_id = ?${accessClause}${cursor ? " AND (s.created_at < ? OR (s.created_at = ? AND s.id < ?))" : ""}
       ORDER BY s.created_at DESC, s.id DESC
       LIMIT ?`
    )
      .bind(...salesBindings)
      .all<SaleSummaryBaseRow>(),
    req.env.DB.prepare(
      `SELECT COALESCE(SUM(CASE WHEN s.status = 'active' THEN s.total_paise - COALESCE((SELECT SUM(CASE WHEN p.kind = 'refund' THEN -p.amount_paise ELSE p.amount_paise END) FROM payments AS p WHERE p.sale_id = s.id), 0) ELSE 0 END), 0) AS dues_paise
       FROM sales AS s
       WHERE s.customer_id = ?${accessClause}`
    ).bind(...([customer.id, ...(actor.role === "shopkeeper" ? [actor.id] : [])])).first<{ dues_paise: number }>(),
    req.env.DB
      .prepare(
        `SELECT id, customer_id, rx_date, r_sph, r_cyl, r_axis, r_add, l_sph, l_cyl, l_axis, l_add,
                pd_total, r_pd, l_pd, r_prism, r_base, l_prism, l_base, r_va, l_va, purpose,
                doctor_name, notes, created_by, created_at
         FROM prescriptions
         WHERE customer_id = ?
         ORDER BY rx_date DESC, created_at DESC, id DESC
         LIMIT 25`
      )
      .bind(customer.id)
      .all<PrescriptionRow>()
  ]);

  const pageRows = sales.results.length > 25 ? sales.results.slice(0, 25) : sales.results;
  const pagePaymentRows = pageRows.length
    ? await req.env.DB.prepare(
      `SELECT sale_id, COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount_paise ELSE amount_paise END), 0) AS paid_paise
       FROM payments
       WHERE sale_id IN (SELECT value FROM json_each(?))
       GROUP BY sale_id`
    ).bind(JSON.stringify(pageRows.map((sale) => sale.id))).all<{ sale_id: string; paid_paise: number }>()
    : { results: [] as Array<{ sale_id: string; paid_paise: number }> };
  const paidBySale = new Map(pagePaymentRows.results.map((row) => [row.sale_id, row.paid_paise]));
  const saleResponse = pageRows.map((sale) => {
    const summary = paymentSummary(sale.total_paise, paidBySale.get(sale.id) ?? 0, sale.status);
    return Object.assign({}, sale, { paid_paise: paidBySale.get(sale.id) ?? 0 }, summary);
  });
  const last = pageRows.at(-1);

  res.json({
    customer: customerResponse(customer),
    sales: saleResponse,
    prescriptions: prescriptions.results.map(prescriptionResponse),
    dues_paise: totals?.dues_paise ?? 0,
    next_cursor: sales.results.length > 25 && last ? encodeCursor(last.created_at, last.id) : null
  });
};

export const patchCustomer: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const existing = await findCustomer(req.env, req.params.id);
  if (!existing) throw new BlazeError(404, "Customer not found", { code: "CUSTOMER_NOT_FOUND" });
  const input = await parseJson(req, customerPatchSchema);
  const fields = (["name", "phone", "alt_phone", "email", "address", "state_code", "dob", "notes"] as const)
    .filter((field) => input[field] !== undefined);
  const at = new Date().toISOString();

  await req.env.DB.batch([
    req.env.DB
      .prepare(
        `UPDATE customers SET ${fields.map((field) => `${field} = ?, `).join("")}updated_at = ?
         WHERE id = ?`
      )
      .bind(...fields.map((field) => input[field] ?? null), at, existing.id),
    auditStatement(req.env, {
      userId: actor.id,
      action: "customer.update",
      entity: "customers",
      entityId: existing.id,
      metadata: { name: input.name ?? existing.name, phone: input.phone ?? existing.phone },
      at
    })
  ]);

  const customer = await findCustomer(req.env, existing.id);
  res.json(customer ? customerResponse(customer) : { id: existing.id });
};

const listPrescriptions: Handler<Env> = async (req, res) => {
  const customer = await findCustomer(req.env, req.params.id);
  if (!customer) throw new BlazeError(404, "Customer not found", { code: "CUSTOMER_NOT_FOUND" });
  const rows = await req.env.DB
    .prepare(
      `SELECT id, customer_id, rx_date, r_sph, r_cyl, r_axis, r_add, l_sph, l_cyl, l_axis, l_add,
              pd_total, r_pd, l_pd, r_prism, r_base, l_prism, l_base, r_va, l_va, purpose,
              doctor_name, notes, created_by, created_at
       FROM prescriptions
       WHERE customer_id = ?
       ORDER BY rx_date DESC, created_at DESC, id DESC
       LIMIT 100`
    )
    .bind(customer.id)
    .all<PrescriptionRow>();
  res.json({ prescriptions: rows.results.map(prescriptionResponse) });
};

const createPrescription: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const customer = await findCustomer(req.env, req.params.id);
  if (!customer) throw new BlazeError(404, "Customer not found", { code: "CUSTOMER_NOT_FOUND" });

  const input = normalizePrescription(await parseJson(req, prescriptionInputSchema));
  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  await req.env.DB.batch([
    req.env.DB
      .prepare(
        `INSERT INTO prescriptions
         (id, customer_id, rx_date, r_sph, r_cyl, r_axis, r_add, l_sph, l_cyl, l_axis, l_add,
          pd_total, r_pd, l_pd, r_prism, r_base, l_prism, l_base, r_va, l_va, purpose, doctor_name, notes, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        customer.id,
        input.rx_date,
        input.r_sph,
        input.r_cyl,
        input.r_axis ?? null,
        input.r_add,
        input.l_sph,
        input.l_cyl,
        input.l_axis ?? null,
        input.l_add,
        input.pd_total ?? null,
        input.r_pd ?? null,
        input.l_pd ?? null,
        input.r_prism ?? null,
        input.r_base ?? null,
        input.l_prism ?? null,
        input.l_base ?? null,
        input.r_va ?? null,
        input.l_va ?? null,
        input.purpose ?? null,
        input.doctor_name ?? null,
        input.notes ?? null,
        actor.id,
        at
      ),
    auditStatement(req.env, {
      userId: actor.id,
      action: "prescription.create",
      entity: "prescriptions",
      entityId: id,
      metadata: { customerId: customer.id, rxDate: input.rx_date },
      at
    })
  ]);

  const prescription = await findPrescription(req.env, id);
  res.status(201).json(prescription ? prescriptionResponse(prescription) : { id });
};

export function customersRouter(): Router<Env> {
  const router = new Router<Env>();
  router.get("/", requireAuth, listCustomers);
  router.post("/", requireAuth, createCustomer);
  router.get("/:id/prescriptions", requireAuth, listPrescriptions);
  router.post("/:id/prescriptions", requireAuth, createPrescription);
  router.get("/:id", requireAuth, getCustomer);
  router.patch("/:id", requireAuth, patchCustomer);
  return router;
}
