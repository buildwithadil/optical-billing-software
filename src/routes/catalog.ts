import { BlazeError, Router } from "blazefw";
import type { Handler } from "blazefw";
import {
  categoryInputSchema,
  categoryPatchSchema,
  catalogQuerySchema,
  productInputSchema,
  productPatchSchema
} from "../../shared/schemas";
import { requireAuth, requireRole } from "../middleware/auth";
import { auditStatement } from "../lib/audit";
import { parseJson, parseQuery } from "../lib/http";
import { defaultCatalogOptions, readSetting } from "../lib/settings";
import { getAuthenticatedUser } from "../lib/session";
import type { Env } from "../types";

interface CategoryRow {
  id: string;
  name: string;
  kind: "frame" | "lens" | "contact_lens" | "sunglasses" | "accessory" | "service" | "other";
  requires_rx: number;
  hsn: string | null;
  gst_rate_bp: number;
  sort_order: number;
  active: number;
}

interface ProductRow {
  id: string;
  category_id: string;
  name: string;
  brand: string | null;
  default_price_paise: number;
  hsn: string | null;
  gst_rate_bp: number | null;
  details_json: string | null;
  active: number;
  created_at: string;
}

function categoryResponse(row: CategoryRow) {
  return { ...row, requires_rx: row.requires_rx === 1, active: row.active === 1 };
}

function productResponse(row: ProductRow) {
  return { ...row, active: row.active === 1 };
}

async function categoryExists(env: Env, id: string): Promise<boolean> {
  const row = await env.DB.prepare("SELECT id FROM categories WHERE id = ?").bind(id).first<{ id: string }>();
  return Boolean(row);
}

const getCatalog: Handler<Env> = async (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const query = parseQuery(req, catalogQuerySchema);
  const includeInactive = query.include_inactive === "1" && user.role === "admin";
  const categoryQuery = includeInactive
    ? `SELECT id, name, kind, requires_rx, hsn, gst_rate_bp, sort_order, active
       FROM categories ORDER BY sort_order, name COLLATE NOCASE LIMIT 100`
    : `SELECT id, name, kind, requires_rx, hsn, gst_rate_bp, sort_order, active
       FROM categories WHERE active = 1 ORDER BY sort_order, name COLLATE NOCASE LIMIT 100`;
  const productQuery = includeInactive
    ? `SELECT p.id, p.category_id, p.name, p.brand, p.default_price_paise, p.hsn,
              p.gst_rate_bp, p.details_json, p.active, p.created_at
       FROM products AS p
       INNER JOIN categories AS c ON c.id = p.category_id
       ORDER BY c.sort_order, p.name COLLATE NOCASE LIMIT 500`
    : `SELECT p.id, p.category_id, p.name, p.brand, p.default_price_paise, p.hsn,
              p.gst_rate_bp, p.details_json, p.active, p.created_at
       FROM products AS p
       INNER JOIN categories AS c ON c.id = p.category_id
       WHERE p.active = 1 AND c.active = 1
       ORDER BY c.sort_order, p.name COLLATE NOCASE LIMIT 500`;

  const [categories, products, options] = await Promise.all([
    req.env.DB.prepare(categoryQuery).all<CategoryRow>(),
    req.env.DB.prepare(productQuery).all<ProductRow>(),
    readSetting(req.env, "catalog_options", defaultCatalogOptions)
  ]);

  res.json({
    categories: categories.results.map(categoryResponse),
    products: products.results.map(productResponse),
    catalog_options: options
  });
};

const createCategory: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const input = await parseJson(req, categoryInputSchema);
  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  await req.env.DB.batch([
    req.env.DB
      .prepare(
        `INSERT INTO categories (id, name, kind, requires_rx, hsn, gst_rate_bp, sort_order, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, input.name, input.kind, input.requires_rx ? 1 : 0, input.hsn ?? null, input.gst_rate_bp, input.sort_order, input.active ? 1 : 0),
    auditStatement(req.env, {
      userId: actor.id,
      action: "catalog.category.create",
      entity: "categories",
      entityId: id,
      metadata: { name: input.name, kind: input.kind },
      at
    })
  ]);
  res.status(201).json({ id, ...input });
};

const patchCategory: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const parsed = await parseJson(req, categoryPatchSchema);
  const existing = await req.env.DB
    .prepare("SELECT id, name, kind, requires_rx, hsn, gst_rate_bp, sort_order, active FROM categories WHERE id = ?")
    .bind(parsed.id)
    .first<CategoryRow>();
  if (!existing) throw new BlazeError(404, "Category not found", { code: "CATEGORY_NOT_FOUND" });

  const input = categoryInputSchema.parse({
    name: existing.name,
    kind: existing.kind,
    requires_rx: existing.requires_rx === 1,
    hsn: existing.hsn,
    gst_rate_bp: existing.gst_rate_bp,
    sort_order: existing.sort_order,
    active: existing.active === 1,
    ...parsed
  });
  const at = new Date().toISOString();
  await req.env.DB.batch([
    req.env.DB
      .prepare(
        `UPDATE categories SET name = ?, kind = ?, requires_rx = ?, hsn = ?, gst_rate_bp = ?, sort_order = ?, active = ?
         WHERE id = ?`
      )
      .bind(input.name, input.kind, input.requires_rx ? 1 : 0, input.hsn ?? null, input.gst_rate_bp, input.sort_order, input.active ? 1 : 0, parsed.id),
    auditStatement(req.env, {
      userId: actor.id,
      action: "catalog.category.update",
      entity: "categories",
      entityId: parsed.id,
      metadata: { name: input.name, kind: input.kind, active: input.active },
      at
    })
  ]);
  res.json({ id: parsed.id, ...input });
};

const createProduct: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const input = await parseJson(req, productInputSchema);
  if (!(await categoryExists(req.env, input.category_id))) {
    throw new BlazeError(422, "Category not found", { code: "CATEGORY_NOT_FOUND" });
  }
  if (input.details_json) {
    try {
      JSON.parse(input.details_json);
    } catch {
      throw new BlazeError(422, "Details must be valid JSON", { code: "INVALID_DETAILS_JSON" });
    }
  }

  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  await req.env.DB.batch([
    req.env.DB
      .prepare(
        `INSERT INTO products
         (id, category_id, name, brand, default_price_paise, hsn, gst_rate_bp, details_json, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, input.category_id, input.name, input.brand ?? null, input.default_price_paise, input.hsn ?? null, input.gst_rate_bp ?? null, input.details_json ?? null, input.active ? 1 : 0, at),
    auditStatement(req.env, {
      userId: actor.id,
      action: "catalog.product.create",
      entity: "products",
      entityId: id,
      metadata: { name: input.name, categoryId: input.category_id },
      at
    })
  ]);
  res.status(201).json({ id, ...input });
};

const patchProduct: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const parsed = await parseJson(req, productPatchSchema);
  const existing = await req.env.DB
    .prepare(
      `SELECT id, category_id, name, brand, default_price_paise, hsn, gst_rate_bp, details_json, active, created_at
       FROM products WHERE id = ?`
    )
    .bind(parsed.id)
    .first<ProductRow>();
  if (!existing) throw new BlazeError(404, "Product not found", { code: "PRODUCT_NOT_FOUND" });

  const input = productInputSchema.parse({
    category_id: existing.category_id,
    name: existing.name,
    brand: existing.brand,
    default_price_paise: existing.default_price_paise,
    hsn: existing.hsn,
    gst_rate_bp: existing.gst_rate_bp,
    details_json: existing.details_json,
    active: existing.active === 1,
    ...parsed
  });
  if (!(await categoryExists(req.env, input.category_id))) {
    throw new BlazeError(422, "Category not found", { code: "CATEGORY_NOT_FOUND" });
  }
  if (input.details_json) {
    try {
      JSON.parse(input.details_json);
    } catch {
      throw new BlazeError(422, "Details must be valid JSON", { code: "INVALID_DETAILS_JSON" });
    }
  }

  const at = new Date().toISOString();
  await req.env.DB.batch([
    req.env.DB
      .prepare(
        `UPDATE products SET category_id = ?, name = ?, brand = ?, default_price_paise = ?, hsn = ?,
         gst_rate_bp = ?, details_json = ?, active = ? WHERE id = ?`
      )
      .bind(input.category_id, input.name, input.brand ?? null, input.default_price_paise, input.hsn ?? null, input.gst_rate_bp ?? null, input.details_json ?? null, input.active ? 1 : 0, parsed.id),
    auditStatement(req.env, {
      userId: actor.id,
      action: "catalog.product.update",
      entity: "products",
      entityId: parsed.id,
      metadata: { name: input.name, categoryId: input.category_id, active: input.active },
      at
    })
  ]);
  res.json({ id: parsed.id, ...input, created_at: existing.created_at });
};

export function catalogRouter(): Router<Env> {
  const router = new Router<Env>();
  router.get("/", requireAuth, getCatalog);
  router.post("/categories", requireAuth, requireRole("admin"), createCategory);
  router.patch("/categories", requireAuth, requireRole("admin"), patchCategory);
  router.post("/products", requireAuth, requireRole("admin"), createProduct);
  router.patch("/products", requireAuth, requireRole("admin"), patchProduct);
  return router;
}
