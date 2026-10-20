import { BlazeError, Router } from "blazefw";
import type { Handler } from "blazefw";
import { lensNameInputSchema, lensNameListQuerySchema, lensNamePatchSchema } from "../../shared/schemas";
import { requireAuth } from "../middleware/auth";
import { auditStatement } from "../lib/audit";
import { catalogChangeAudits } from "../lib/catalog";
import { parseJson, parseQuery } from "../lib/http";
import { getAuthenticatedUser } from "../lib/session";
import type { Env } from "../types";

interface LensNameRow {
  id: string;
  name: string;
  sort_order: number;
  active: number;
}

function lensNameResponse(row: LensNameRow) {
  return { id: row.id, name: row.name, sort_order: row.sort_order, active: row.active === 1 };
}

export function lensNamePatchAllowed(role: "admin" | "shopkeeper", fields: string[]): boolean {
  return role === "admin" || fields.every((field) => field === "name");
}

export function lensNamePatchUpdate(patch: ReturnType<typeof lensNamePatchSchema.parse>) {
  const fields = (["name", "sort_order", "active"] as const).filter((field) => field in patch);
  return {
    fields,
    values: fields.map((field) => field === "active" ? (patch[field] ? 1 : 0) : patch[field])
  };
}

function duplicateError(): BlazeError {
  return new BlazeError(409, "A lens name with this name already exists", { code: "LENS_NAME_EXISTS" });
}

export function lensNameConflict(existingName: string, candidateName: string): boolean {
  return existingName.trim().toLocaleLowerCase() === candidateName.trim().toLocaleLowerCase();
}

async function lensNameByName(env: Env, name: string, exceptId?: string): Promise<LensNameRow | null> {
  const statement = exceptId
    ? env.DB.prepare("SELECT id, name, sort_order, active FROM lens_names WHERE name = ? COLLATE NOCASE AND id <> ? LIMIT 1").bind(name, exceptId)
    : env.DB.prepare("SELECT id, name, sort_order, active FROM lens_names WHERE name = ? COLLATE NOCASE LIMIT 1").bind(name);
  return statement.first<LensNameRow>();
}

const listLensNames: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const query = parseQuery(req, lensNameListQuerySchema);
  const includeInactive = actor.role === "admin" && (query.include_inactive === "1" || query.all === "1");
  const rows = await req.env.DB.prepare(
    `SELECT id, name, sort_order, active FROM lens_names${includeInactive ? "" : " WHERE active = 1"}
     ORDER BY sort_order, name COLLATE NOCASE LIMIT 200`
  ).all<LensNameRow>();
  res.json({ lens_names: rows.results.map(lensNameResponse) });
};

export const removeLensName: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  if (actor.role !== "admin") throw new BlazeError(403, "Only admins can remove lens names", { code: "INSUFFICIENT_PERMISSIONS" });
  const id = req.params.id;
  const existing = await req.env.DB.prepare("SELECT id, name, active FROM lens_names WHERE id = ?").bind(id).first<LensNameRow>();
  if (!existing) throw new BlazeError(404, "Lens name not found", { code: "LENS_NAME_NOT_FOUND" });
  const references = await req.env.DB.prepare(
    `WITH known_names(name) AS (
       SELECT ?
       UNION
       SELECT json_extract(meta_json, '$.previous_name')
       FROM audit_log
       WHERE entity = 'lens_names' AND entity_id = ? AND action = 'lens_name.rename'
         AND json_valid(meta_json) = 1
     )
     SELECT COUNT(*) AS count
     FROM sale_items
     WHERE EXISTS (
       SELECT 1 FROM known_names
       WHERE CASE WHEN json_valid(sale_items.details_json) = 1
                  THEN json_extract(sale_items.details_json, '$.lens_name')
                  ELSE NULL END = known_names.name COLLATE NOCASE
     )`
  ).bind(existing.name, id).first<{ count: number }>();
  const referenceCount = Number(references?.count ?? 0);
  const used = referenceCount > 0;
  const at = new Date().toISOString();
  await req.env.DB.batch([
    used ? req.env.DB.prepare("UPDATE lens_names SET active = 0 WHERE id = ?").bind(id) : req.env.DB.prepare("DELETE FROM lens_names WHERE id = ?").bind(id),
    auditStatement(req.env, {
      userId: actor.id,
      action: "lens_name.remove",
      entity: "lens_names",
      entityId: id,
      metadata: { name: existing.name, outcome: used ? "hidden" : "deleted", reference_count: referenceCount },
      at
    })
  ]);
  res.json({ ok: true, outcome: used ? "hidden" : "deleted", message: used ? "Used on past bills, so it was hidden. Bills keep their name." : "Lens name removed." });
};

export const createLensName: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const input = await parseJson(req, lensNameInputSchema);
  const existing = await lensNameByName(req.env, input.name);
  if (existing) {
    res.json(lensNameResponse(existing));
    return;
  }
  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  try {
    await req.env.DB.batch([
      req.env.DB.prepare(
        `INSERT INTO lens_names (id, name, sort_order, active, created_by, created_at)
         VALUES (?, ?, COALESCE((SELECT MAX(sort_order) + 1 FROM lens_names), 0), 1, ?, ?)`
      ).bind(id, input.name, actor.id, at),
      auditStatement(req.env, {
        userId: actor.id,
        action: "lens_name.create",
        entity: "lens_names",
        entityId: id,
        metadata: input,
        at
      })
    ]);
  } catch (error) {
    const duplicate = await lensNameByName(req.env, input.name);
    if (duplicate) {
      res.json(lensNameResponse(duplicate));
      return;
    }
    throw error;
  }
  const row = await req.env.DB.prepare("SELECT id, name, sort_order, active FROM lens_names WHERE id = ?").bind(id).first<LensNameRow>();
  res.status(201).json(row ? lensNameResponse(row) : { id, ...input });
};

export const patchLensName: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const parsed = await parseJson(req, lensNamePatchSchema);
  const update = lensNamePatchUpdate(parsed);
  if (!lensNamePatchAllowed(actor.role, update.fields)) {
    throw new BlazeError(403, "Only admins can change lens name status or order", { code: "INSUFFICIENT_PERMISSIONS" });
  }
  const existing = await req.env.DB.prepare("SELECT id, name, sort_order, active FROM lens_names WHERE id = ?")
    .bind(parsed.id)
    .first<LensNameRow>();
  if (!existing) throw new BlazeError(404, "Lens name not found", { code: "LENS_NAME_NOT_FOUND" });
  if (parsed.name !== undefined && parsed.name !== existing.name && await lensNameByName(req.env, parsed.name, parsed.id)) throw duplicateError();

  const assignments = update.fields.map((field) => `${field} = ?`);
  const at = new Date().toISOString();
  const statements: D1PreparedStatement[] = catalogChangeAudits("lens_name", existing, parsed).map((change) => auditStatement(req.env, {
    userId: actor.id,
    action: change.action,
    entity: "lens_names",
    entityId: parsed.id,
    metadata: change.metadata,
    at
  }));
  if (assignments.length > 0) {
    statements.unshift(req.env.DB.prepare(`UPDATE lens_names SET ${assignments.join(", ")} WHERE id = ?`).bind(...update.values, parsed.id));
  }
  try {
    if (statements.length > 0) await req.env.DB.batch(statements);
  } catch (error) {
    if (parsed.name !== undefined && parsed.name !== existing.name && await lensNameByName(req.env, parsed.name, parsed.id)) throw duplicateError();
    throw error;
  }
  const row = await req.env.DB.prepare("SELECT id, name, sort_order, active FROM lens_names WHERE id = ?").bind(parsed.id).first<LensNameRow>();
  res.json(row ? lensNameResponse(row) : { id: parsed.id });
};

export function lensNamesRouter(): Router<Env> {
  const router = new Router<Env>();
  router.get("/", requireAuth, listLensNames);
  router.post("/", requireAuth, createLensName);
  router.patch("/", requireAuth, patchLensName);
  router.delete("/:id", requireAuth, removeLensName);
  return router;
}
