import { BlazeError, Router } from "blazefw";
import type { Handler } from "blazefw";
import { categoryInputSchema, categoryListQuerySchema, categoryPatchSchema } from "../../shared/schemas";
import { requireAuth, requireRole } from "../middleware/auth";
import { auditStatement } from "../lib/audit";
import { parseJson, parseQuery } from "../lib/http";
import { getAuthenticatedUser } from "../lib/session";
import type { Env } from "../types";

interface CategoryRow {
  id: string;
  name: string;
  sort_order: number;
  active: number;
}

function categoryResponse(row: CategoryRow) {
  return { id: row.id, name: row.name, sort_order: row.sort_order, active: row.active === 1 };
}

export function categoryPatchUpdate(patch: ReturnType<typeof categoryPatchSchema.parse>) {
  const fields = (["name", "sort_order", "active"] as const).filter((field) => field in patch);
  return {
    fields,
    values: fields.map((field) => field === "active" ? (patch[field] ? 1 : 0) : patch[field])
  };
}

const listCategories: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const query = parseQuery(req, categoryListQuerySchema);
  const includeInactive = actor.role === "admin" && query.include_inactive === "1";
  const rows = await req.env.DB
    .prepare(`SELECT id, name, sort_order, active FROM categories${includeInactive ? "" : " WHERE active = 1"} ORDER BY sort_order, name COLLATE NOCASE LIMIT 200`)
    .all<CategoryRow>();
  res.json({ categories: rows.results.map(categoryResponse) });
};

const createCategory: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const input = await parseJson(req, categoryInputSchema);
  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  await req.env.DB.batch([
    req.env.DB.prepare(
      "INSERT INTO categories (id, name, sort_order, active) VALUES (?, ?, ?, ?)"
    ).bind(id, input.name, input.sort_order, input.active ? 1 : 0),
    auditStatement(req.env, {
      userId: actor.id,
      action: "category.create",
      entity: "categories",
      entityId: id,
      metadata: input,
      at
    })
  ]);
  res.status(201).json({ id, ...input });
};

const patchCategory: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const parsed = await parseJson(req, categoryPatchSchema);
  const existing = await req.env.DB.prepare("SELECT id, name, sort_order, active FROM categories WHERE id = ?")
    .bind(parsed.id)
    .first<CategoryRow>();
  if (!existing) throw new BlazeError(404, "Category not found", { code: "CATEGORY_NOT_FOUND" });
  const at = new Date().toISOString();
  const update = categoryPatchUpdate(parsed);
  const assignments = update.fields.map((field) => `${field} = ?`);
  const values = update.values;
  const statements: D1PreparedStatement[] = [auditStatement(req.env, {
    userId: actor.id,
    action: "category.update",
    entity: "categories",
    entityId: parsed.id,
    metadata: parsed,
    at
  })];
  if (update.fields.length > 0) {
    statements.unshift(req.env.DB.prepare(`UPDATE categories SET ${assignments.join(", ")} WHERE id = ?`).bind(...values, parsed.id));
  }
  await req.env.DB.batch(statements);
  const row = await req.env.DB.prepare("SELECT id, name, sort_order, active FROM categories WHERE id = ?")
    .bind(parsed.id)
    .first<CategoryRow>();
  res.json(row ? categoryResponse(row) : { id: parsed.id });
};

export function categoriesRouter(): Router<Env> {
  const router = new Router<Env>();
  router.get("/", requireAuth, listCategories);
  router.post("/", requireAuth, requireRole("admin"), createCategory);
  router.patch("/", requireAuth, requireRole("admin"), patchCategory);
  return router;
}
