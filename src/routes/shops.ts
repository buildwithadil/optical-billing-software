import { BlazeError, Router } from "blazefw";
import type { Handler } from "blazefw";
import { shopInputSchema, shopPatchSchema } from "../../shared/schemas";
import { requireAuth, requireRole } from "../middleware/auth";
import { auditStatement } from "../lib/audit";
import { parseJson } from "../lib/http";
import { getAuthenticatedUser } from "../lib/session";
import type { Env } from "../types";

interface ShopRow {
  id: string;
  name: string;
  legal_name: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  state_code: string | null;
  pincode: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  tax_inclusive: number;
  upi_vpa: string | null;
  upi_payee_name: string | null;
  invoice_prefix: string;
  invoice_format: string;
  logo_data_url: string | null;
  invoice_accent: string | null;
  invoice_header: string | null;
  invoice_footer: string | null;
  invoice_terms: string | null;
  paper_format: "5X7" | "A4" | "THERMAL80";
  active: number;
  created_at: string;
  updated_at: string;
}

function adminShop(row: ShopRow) {
  return {
    ...row,
    tax_inclusive: row.tax_inclusive === 1,
    active: row.active === 1
  };
}

function publicShop(row: ShopRow) {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    city: row.city,
    state: row.state,
    state_code: row.state_code,
    phone: row.phone,
    gst_applied: Boolean(row.gstin?.trim()),
    tax_inclusive: row.tax_inclusive === 1,
    upi_vpa: row.upi_vpa,
    upi_payee_name: row.upi_payee_name
  };
}

function shopValues(input: ReturnType<typeof shopInputSchema.parse>) {
  return [
    input.name,
    input.legal_name ?? null,
    input.address ?? null,
    input.city ?? null,
    input.state ?? null,
    input.state_code ?? null,
    input.pincode ?? null,
    input.phone ?? null,
    input.email ?? null,
    input.gstin || null,
    input.tax_inclusive ? 1 : 0,
    input.upi_vpa ?? null,
    input.upi_payee_name ?? null,
    input.invoice_prefix,
    input.invoice_format,
    input.logo_data_url ?? null,
    input.invoice_accent ?? null,
    input.invoice_header ?? null,
    input.invoice_footer ?? null,
    input.invoice_terms ?? null,
    input.paper_format,
    input.active ? 1 : 0
  ];
}

export function rowToInput(row: ShopRow) {
  return {
    name: row.name,
    legal_name: row.legal_name,
    address: row.address,
    city: row.city,
    state: row.state,
    state_code: row.state_code,
    pincode: row.pincode,
    phone: row.phone,
    email: row.email,
    gstin: row.gstin,
    tax_inclusive: row.tax_inclusive === 1,
    upi_vpa: row.upi_vpa,
    upi_payee_name: row.upi_payee_name,
    invoice_prefix: row.invoice_prefix,
    invoice_format: row.invoice_format,
    logo_data_url: row.logo_data_url,
    invoice_accent: row.invoice_accent,
    invoice_header: row.invoice_header,
    invoice_footer: row.invoice_footer,
    invoice_terms: row.invoice_terms,
    paper_format: row.paper_format,
    active: row.active === 1
  };
}

export function mergeShopPatch(row: ShopRow, patch: ReturnType<typeof shopPatchSchema.parse>) {
  const { id: _id, ...fields } = patch;
  return shopInputSchema.parse({ ...rowToInput(row), ...fields });
}

const shopPatchColumns = [
  "name", "legal_name", "address", "city", "state", "state_code", "pincode", "phone", "email", "gstin",
  "tax_inclusive", "upi_vpa", "upi_payee_name", "invoice_prefix", "invoice_format", "logo_data_url",
  "invoice_accent", "invoice_header", "invoice_footer", "invoice_terms", "paper_format", "active"
] as const;

export function shopPatchUpdate(patch: ReturnType<typeof shopPatchSchema.parse>) {
  const fields = shopPatchColumns.filter((column) => column in patch);
  const values = fields.map((column) => {
    const value = patch[column];
    if (column === "tax_inclusive" || column === "active") return value ? 1 : 0;
    if (column === "gstin") return value || null;
    return value ?? null;
  });
  return { fields, values };
}

export function shopPatchStatement(env: Env, id: string, patch: ReturnType<typeof shopPatchSchema.parse>, updatedAt: string, protectLastActive = false) {
  const update = shopPatchUpdate(patch);
  const assignments = update.fields.map((column) => `${column} = ?`);
  assignments.push("updated_at = ?");
  const guard = protectLastActive && patch.active === false
    ? " AND (active = 0 OR (SELECT COUNT(*) FROM shops WHERE active = 1) > 1)"
    : "";
  return env.DB.prepare(`UPDATE shops SET ${assignments.join(", ")} WHERE id = ?${guard}`).bind(...update.values, updatedAt, id);
}

export function shopDeletionConflict({ sales, active, activeShopCount }: { sales: number; active: boolean; activeShopCount: number }): "SHOP_HAS_SALES" | "LAST_ACTIVE_SHOP" | null {
  if (sales > 0) return "SHOP_HAS_SALES";
  if (active && activeShopCount <= 1) return "LAST_ACTIVE_SHOP";
  return null;
}

export function shopArchiveConflict({ active, activeShopCount }: { active: boolean; activeShopCount: number }): "LAST_ACTIVE_SHOP" | null {
  return active && activeShopCount <= 1 ? "LAST_ACTIVE_SHOP" : null;
}

const listShops: Handler<Env> = async (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });

  const rows = user.role === "admin"
    ? await req.env.DB.prepare(
        `SELECT id, name, legal_name, address, city, state, state_code, pincode, phone, email,
                gstin, tax_inclusive, upi_vpa, upi_payee_name, invoice_prefix, invoice_format,
                logo_data_url, invoice_accent, invoice_header, invoice_footer, invoice_terms,
                paper_format, active, created_at, updated_at
         FROM shops ORDER BY name COLLATE NOCASE LIMIT 200`
      ).all<ShopRow>()
    : await req.env.DB
        .prepare(
          `SELECT s.id, s.name, s.legal_name, s.address, s.city, s.state, s.state_code, s.pincode, s.phone, s.email,
                  s.gstin, s.tax_inclusive, s.upi_vpa, s.upi_payee_name, s.invoice_prefix, s.invoice_format,
                  s.logo_data_url, s.invoice_accent, s.invoice_header, s.invoice_footer, s.invoice_terms,
                  s.paper_format, s.active, s.created_at, s.updated_at
           FROM shops AS s
           INNER JOIN user_shops AS us ON us.shop_id = s.id
           WHERE us.user_id = ? AND s.active = 1
            ORDER BY s.name COLLATE NOCASE LIMIT 200`
        )
        .bind(user.id)
        .all<ShopRow>();

  const shops = user.role === "admin" ? rows.results.map(adminShop) : rows.results.map(publicShop);
  res.json({ shops });
};

const createShop: Handler<Env> = async (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const input = await parseJson(req, shopInputSchema);
  const id = crypto.randomUUID();
  const at = new Date().toISOString();

  await req.env.DB.batch([
    req.env.DB
      .prepare(
        `INSERT INTO shops
         (id, name, legal_name, address, city, state, state_code, pincode, phone, email,
          gstin, tax_inclusive, upi_vpa, upi_payee_name, invoice_prefix, invoice_format,
          logo_data_url, invoice_accent, invoice_header, invoice_footer, invoice_terms,
          paper_format, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, ...shopValues(input), at, at),
    auditStatement(req.env, {
      userId: user.id,
      shopId: id,
      action: "shop.create",
      entity: "shops",
      entityId: id,
       metadata: { name: input.name, invoicePrefix: input.invoice_prefix, gstEnabled: Boolean(input.gstin?.trim()) },
      at
    })
  ]);

  const row = await req.env.DB.prepare(
    `SELECT id, name, legal_name, address, city, state, state_code, pincode, phone, email,
            gstin, tax_inclusive, upi_vpa, upi_payee_name, invoice_prefix, invoice_format,
            logo_data_url, invoice_accent, invoice_header, invoice_footer, invoice_terms,
            paper_format, active, created_at, updated_at
     FROM shops WHERE id = ?`
  ).bind(id).first<ShopRow>();
  res.status(201).json(row ? adminShop(row) : { id });
};

const patchShop: Handler<Env> = async (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const parsed = await parseJson(req, shopPatchSchema);
  const existing = await req.env.DB.prepare(
    `SELECT id, name, legal_name, address, city, state, state_code, pincode, phone, email,
            gstin, tax_inclusive, upi_vpa, upi_payee_name, invoice_prefix, invoice_format,
            logo_data_url, invoice_accent, invoice_header, invoice_footer, invoice_terms,
            paper_format, active, created_at, updated_at
     FROM shops WHERE id = ?`
  ).bind(parsed.id).first<ShopRow>();
  if (!existing) throw new BlazeError(404, "Shop not found", { code: "SHOP_NOT_FOUND" });

  const input = mergeShopPatch(existing, parsed);
  const at = new Date().toISOString();
  const activeChanged = parsed.active !== undefined && parsed.active !== (existing.active === 1);
  const updated = await shopPatchStatement(req.env, parsed.id, parsed, at, activeChanged && parsed.active === false).run();
  if ((updated.meta.changes ?? 0) !== 1) {
    throw new BlazeError(409, "This is the last active shop. Keep one shop active.", { code: "LAST_ACTIVE_SHOP" });
  }
  await auditStatement(req.env, {
    userId: user.id,
    shopId: parsed.id,
    action: activeChanged ? (parsed.active ? "shop.unarchive" : "shop.archive") : "shop.update",
    entity: "shops",
    entityId: parsed.id,
    metadata: { name: input.name, invoicePrefix: input.invoice_prefix, gstEnabled: Boolean(input.gstin?.trim()), ...(activeChanged ? { previousActive: existing.active === 1, active: Boolean(parsed.active) } : {}) },
    at
  }).run();

  const row = await req.env.DB.prepare(
    `SELECT id, name, legal_name, address, city, state, state_code, pincode, phone, email,
            gstin, tax_inclusive, upi_vpa, upi_payee_name, invoice_prefix, invoice_format,
            logo_data_url, invoice_accent, invoice_header, invoice_footer, invoice_terms,
            paper_format, active, created_at, updated_at
     FROM shops WHERE id = ?`
  ).bind(parsed.id).first<ShopRow>();
  res.json(row ? adminShop(row) : { id: parsed.id });
};

const deleteShop: Handler<Env> = async (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const id = req.params.id;
  const existing = await req.env.DB.prepare("SELECT id, name, active FROM shops WHERE id = ?").bind(id).first<{ id: string; name: string; active: number }>();
  if (!existing) throw new BlazeError(404, "Shop not found", { code: "SHOP_NOT_FOUND" });

  const sales = await req.env.DB.prepare("SELECT COUNT(*) AS count FROM sales WHERE shop_id = ?").bind(id).first<{ count: number }>();
  if (Number(sales?.count ?? 0) > 0) throw new BlazeError(409, "This shop has invoices. Archive it instead.", { code: "SHOP_HAS_SALES" });

  const at = new Date().toISOString();
  const eligibleShop = `EXISTS (
    SELECT 1 FROM shops AS target
    WHERE target.id = ?
      AND NOT EXISTS (SELECT 1 FROM sales WHERE shop_id = target.id)
      AND (target.active = 0 OR (SELECT COUNT(*) FROM shops WHERE active = 1) > 1)
  )`;
  const results = await req.env.DB.batch([
    req.env.DB.prepare(`UPDATE audit_log SET shop_id = NULL WHERE shop_id = ? AND ${eligibleShop}`).bind(id, id),
    req.env.DB.prepare(`DELETE FROM user_shops WHERE shop_id = ? AND ${eligibleShop}`).bind(id, id),
    req.env.DB.prepare(`DELETE FROM invoice_counters WHERE shop_id = ? AND ${eligibleShop}`).bind(id, id),
    req.env.DB.prepare(
      `DELETE FROM shops
       WHERE id = ?
         AND NOT EXISTS (SELECT 1 FROM sales WHERE shop_id = ?)
         AND (active = 0 OR (SELECT COUNT(*) FROM shops WHERE active = 1) > 1)`
    ).bind(id, id)
  ]);
  if ((results[3]?.meta.changes ?? 0) !== 1) {
    const salesAfter = await req.env.DB.prepare("SELECT COUNT(*) AS count FROM sales WHERE shop_id = ?").bind(id).first<{ count: number }>();
    if (Number(salesAfter?.count ?? 0) > 0) throw new BlazeError(409, "This shop has invoices. Archive it instead.", { code: "SHOP_HAS_SALES" });
    const activeCount = await req.env.DB.prepare("SELECT COUNT(*) AS count FROM shops WHERE active = 1").first<{ count: number }>();
    if (existing.active === 1 && Number(activeCount?.count ?? 0) <= 1) throw new BlazeError(409, "This is the last active shop. Keep one shop active.", { code: "LAST_ACTIVE_SHOP" });
    throw new BlazeError(404, "Shop not found", { code: "SHOP_NOT_FOUND" });
  }
  await auditStatement(req.env, {
    userId: user.id,
    action: "shop.delete",
    entity: "shops",
    entityId: id,
    metadata: { id, name: existing.name, deleted: true },
    at
  }).run();
  res.json({ ok: true });
};

export function shopsRouter(): Router<Env> {
  const router = new Router<Env>();
  router.get("/", requireAuth, listShops);
  router.post("/", requireAuth, requireRole("admin"), createShop);
  router.patch("/", requireAuth, requireRole("admin"), patchShop);
  router.delete("/:id", requireAuth, requireRole("admin"), deleteShop);
  return router;
}
