import { BlazeError, Router } from "blazefw";
import type { Handler } from "blazefw";
import { categoryInputSchema, categoryListQuerySchema, categoryPatchSchema } from "../../shared/schemas";
import { requireAuth } from "../middleware/auth";
import { auditStatement } from "../lib/audit";
import { catalogChangeAudits } from "../lib/catalog";
import { parseJson, parseQuery } from "../lib/http";
import { getAuthenticatedUser } from "../lib/session";
import type { Env } from "../types";

interface CategoryRow {
  id: string;
  name: string;
  kind: "frame" | "lens" | "contact_lens" | "sunglasses" | "accessory" | "service" | "other";
  requires_rx: number;
  sort_order: number;
  active: number;
}

function categoryResponse(row: CategoryRow) {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    requires_rx: row.requires_rx === 1,
    sort_order: row.sort_order,
    active: row.active === 1
  };
}

export function categoryPatchUpdate(patch: ReturnType<typeof categoryPatchSchema.parse>) {
  const fields = (["name", "kind", "requires_rx", "sort_order", "active"] as const).filter((field) => field in patch);
  return {
    fields,
    values: fields.map((field) => field === "active" || field === "requires_rx" ? (patch[field] ? 1 : 0) : patch[field])
  };
}

export function categoryPatchAllowed(role: "admin" | "shopkeeper", fields: readonly string[]): boolean {
  return role === "admin" || fields.every((field) => field === "name");
}

function duplicateError(): BlazeError {
  return new BlazeError(409, "A category with this name already exists", { code: "CATEGORY_NAME_EXISTS" });
}

export function categoryNameConflict(existingName: string, candidateName: string): boolean {
  return existingName.trim().toLocaleLowerCase() === candidateName.trim().toLocaleLowerCase();
}

async function categoryByName(env: Env, name: string, exceptId?: string): Promise<CategoryRow | null> {
  const statement = exceptId
    ? env.DB.prepare("SELECT id, name, kind, requires_rx, sort_order, active FROM categories WHERE name = ? COLLATE NOCASE AND id <> ? ORDER BY active DESC, sort_order, id LIMIT 1").bind(name, exceptId)
    : env.DB.prepare("SELECT id, name, kind, requires_rx, sort_order, active FROM categories WHERE name = ? COLLATE NOCASE ORDER BY active DESC, sort_order, id LIMIT 1").bind(name);
  return statement.first<CategoryRow>();
}

export async function ensureCategoryNameIndex(env: Env): Promise<void> {
  const index = await env.DB.prepare("SELECT 1 AS present FROM sqlite_master WHERE type = 'index' AND name = 'idx_categories_name_nocase' LIMIT 1").first<{ present: number }>();
  if (index) return;
  const duplicate = await env.DB.prepare("SELECT 1 AS duplicate FROM categories GROUP BY name COLLATE NOCASE HAVING COUNT(*) > 1 LIMIT 1").first<{ duplicate: number }>();
  if (duplicate) return;
  try {
    await env.DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_name_nocase ON categories(name COLLATE NOCASE)").run();
  } catch {
    // This index is optional: the migration's triggers always guard new names.
  }
}

const listCategories: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const query = parseQuery(req, categoryListQuerySchema);
  const includeInactive = actor.role === "admin" && (query.include_inactive === "1" || query.all === "1");
  const rows = await req.env.DB
    .prepare(`SELECT id, name, kind, requires_rx, sort_order, active FROM categories${includeInactive ? "" : " WHERE active = 1"} ORDER BY sort_order, name COLLATE NOCASE LIMIT 200`)
    .all<CategoryRow>();
  res.json({ categories: rows.results.map(categoryResponse) });
};

export const removeCategory: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  if (actor.role !== "admin") throw new BlazeError(403, "Only admins can remove categories", { code: "INSUFFICIENT_PERMISSIONS" });
  const id = req.params.id;
  const existing = await req.env.DB.prepare("SELECT id, name, active FROM categories WHERE id = ?").bind(id).first<{ id: string; name: string; active: number }>();
  if (!existing) throw new BlazeError(404, "Category not found", { code: "CATEGORY_NOT_FOUND" });

  const references = await req.env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM sale_items WHERE category_id = ?) AS sale_item_count,
       (SELECT COUNT(*) FROM products WHERE category_id = ?) AS product_count,
       (SELECT COUNT(*) FROM sale_items AS used_items INNER JOIN products AS used_products ON used_products.id = used_items.product_id WHERE used_products.category_id = ?) AS product_sale_item_count`
  ).bind(id, id, id).first<{ sale_item_count: number; product_count: number; product_sale_item_count: number }>();
  const saleItemCount = Number(references?.sale_item_count ?? 0);
  const productCount = Number(references?.product_count ?? 0);
  const productSaleItemCount = Number(references?.product_sale_item_count ?? 0);
  const used = saleItemCount > 0 || productSaleItemCount > 0;
  const at = new Date().toISOString();
  const outcome = used ? "hidden" : "deleted";
  const statements: D1PreparedStatement[] = [];
  if (used) {
    statements.push(req.env.DB.prepare("UPDATE categories SET active = 0 WHERE id = ?").bind(id));
  } else {
    // Products are unused by the current application. Remove only products that
    // have no issued sale-item reference, so both category FKs remain valid.
    statements.push(req.env.DB.prepare("DELETE FROM products WHERE category_id = ? AND id NOT IN (SELECT product_id FROM sale_items WHERE product_id IS NOT NULL)").bind(id));
    statements.push(req.env.DB.prepare("DELETE FROM categories WHERE id = ?").bind(id));
  }
  statements.push(auditStatement(req.env, {
    userId: actor.id,
    action: "category.remove",
    entity: "categories",
    entityId: id,
    metadata: { name: existing.name, outcome, sale_item_count: saleItemCount, product_count: productCount, product_sale_item_count: productSaleItemCount },
    at
  }));
  await req.env.DB.batch(statements);
  res.json({ ok: true, outcome, message: used ? "Used on past bills, so it was hidden. Bills keep their name." : "Category removed." });
};

export const createCategory: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const input = await parseJson(req, categoryInputSchema);
  if (!categoryPatchAllowed(actor.role, Object.keys(input))) {
    throw new BlazeError(403, "Only admins can set category status, order, or metadata", { code: "INSUFFICIENT_PERMISSIONS" });
  }
  const existing = await categoryByName(req.env, input.name);
  if (existing) {
    res.json(categoryResponse(existing));
    return;
  }
  await ensureCategoryNameIndex(req.env);
  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  try {
    await req.env.DB.batch([
      req.env.DB.prepare(
        "INSERT INTO categories (id, name, kind, requires_rx, sort_order, active) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(id, input.name, input.kind ?? "other", input.requires_rx ? 1 : 0, input.sort_order ?? 0, input.active === false ? 0 : 1),
      auditStatement(req.env, {
        userId: actor.id,
        action: "category.create",
        entity: "categories",
        entityId: id,
        metadata: input,
        at
      })
    ]);
  } catch (error) {
    // A concurrent create can win between the lookup and the insert.
    const duplicate = await categoryByName(req.env, input.name);
    if (duplicate) {
      res.json(categoryResponse(duplicate));
      return;
    }
    throw error;
  }
  const row = await req.env.DB.prepare("SELECT id, name, kind, requires_rx, sort_order, active FROM categories WHERE id = ?").bind(id).first<CategoryRow>();
  res.status(201).json(row ? categoryResponse(row) : { id });
};

export const patchCategory: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const parsed = await parseJson(req, categoryPatchSchema);
  const update = categoryPatchUpdate(parsed);
  if (!categoryPatchAllowed(actor.role, update.fields)) {
    throw new BlazeError(403, "Only admins can change category status, order, or metadata", { code: "INSUFFICIENT_PERMISSIONS" });
  }
  const existing = await req.env.DB.prepare("SELECT id, name, kind, requires_rx, sort_order, active FROM categories WHERE id = ?")
    .bind(parsed.id)
    .first<CategoryRow>();
  if (!existing) throw new BlazeError(404, "Category not found", { code: "CATEGORY_NOT_FOUND" });
  if (parsed.name !== undefined && parsed.name !== existing.name && await categoryByName(req.env, parsed.name, parsed.id)) throw duplicateError();

  const assignments = update.fields.map((field) => `${field} = ?`);
  const at = new Date().toISOString();
  const changes = catalogChangeAudits("category", existing, parsed);
  if ((parsed.kind !== undefined && parsed.kind !== existing.kind)
    || (parsed.requires_rx !== undefined && parsed.requires_rx !== (existing.requires_rx === 1))) {
    changes.push({ action: "category.update", metadata: {
      previous_kind: existing.kind, kind: parsed.kind ?? existing.kind,
      previous_requires_rx: existing.requires_rx === 1, requires_rx: parsed.requires_rx ?? (existing.requires_rx === 1)
    } });
  }
  const statements: D1PreparedStatement[] = changes.map((change) => auditStatement(req.env, {
    userId: actor.id,
    action: change.action,
    entity: "categories",
    entityId: parsed.id,
    metadata: change.metadata,
    at
  }));
  if (assignments.length > 0) {
    statements.unshift(req.env.DB.prepare(`UPDATE categories SET ${assignments.join(", ")} WHERE id = ?`).bind(...update.values, parsed.id));
  }
  try {
    if (statements.length > 0) await req.env.DB.batch(statements);
  } catch (error) {
    if (parsed.name !== undefined && parsed.name !== existing.name && await categoryByName(req.env, parsed.name, parsed.id)) throw duplicateError();
    throw error;
  }
  await ensureCategoryNameIndex(req.env);
  const row = await req.env.DB.prepare("SELECT id, name, kind, requires_rx, sort_order, active FROM categories WHERE id = ?")
    .bind(parsed.id)
    .first<CategoryRow>();
  res.json(row ? categoryResponse(row) : { id: parsed.id });
};

export function categoriesRouter(): Router<Env> {
  const router = new Router<Env>();
  router.get("/", requireAuth, listCategories);
  router.post("/", requireAuth, createCategory);
  router.patch("/", requireAuth, patchCategory);
  router.delete("/:id", requireAuth, removeCategory);
  return router;
}
