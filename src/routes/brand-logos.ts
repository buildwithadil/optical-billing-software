import { BlazeError, Router } from "blazefw";
import type { Handler } from "blazefw";
import { brandLogoInputSchema, brandLogoPatchSchema } from "../../shared/schemas";
import { requireAuth, requireRole } from "../middleware/auth";
import { parseJson } from "../lib/http";
import { getAuthenticatedUser } from "../lib/session";
import type { Env } from "../types";
import { brandLogoStorage, type BrandLogoStorage } from "../lib/brand-logo-storage";

const MAX_ACTIVE_BRAND_LOGOS = 7;

interface BrandLogoRow {
  id: string;
  name: string;
  data_url: string;
  sort_order: number;
  active: number;
  created_at: string;
}

function listQuery(storage: BrandLogoStorage): string {
  if (storage.kind === "legacy") {
    return `SELECT id, name, logo_data_url AS data_url,
              ROW_NUMBER() OVER (ORDER BY created_at, id) - 1 AS sort_order,
              CASE WHEN hidden = 1 THEN 0 ELSE 1 END AS active,
              created_at
       FROM brand_logos
       ORDER BY created_at, name COLLATE NOCASE, id
       LIMIT 200`;
  }
  return `SELECT id, name, data_url, sort_order, active, created_at
          FROM brand_logos
          ORDER BY sort_order, name COLLATE NOCASE, id
          LIMIT 200`;
}

function oneQuery(storage: BrandLogoStorage): string {
  return storage.kind === "legacy"
    ? "SELECT id, name, logo_data_url AS data_url, ROW_NUMBER() OVER (ORDER BY created_at, id) - 1 AS sort_order, CASE WHEN hidden = 1 THEN 0 ELSE 1 END AS active, created_at FROM brand_logos WHERE id = ?"
    : "SELECT id, name, data_url, sort_order, active, created_at FROM brand_logos WHERE id = ?";
}

function auditAfterChange(
  env: Env,
  input: { userId: string; action: string; entityId: string; metadata: Record<string, unknown>; at: string }
): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO audit_log (id, user_id, shop_id, action, entity, entity_id, meta_json, at)
     SELECT ?, ?, NULL, ?, 'brand_logos', ?, ?, ? WHERE changes() = 1`
  ).bind(
    crypto.randomUUID(),
    input.userId,
    input.action,
    input.entityId,
    JSON.stringify(input.metadata),
    input.at
  );
}

export function brandLogoResponse(row: BrandLogoRow) {
  return {
    id: row.id,
    name: row.name,
    data_url: row.data_url,
    sort_order: row.sort_order,
    active: row.active === 1,
    created_at: row.created_at
  };
}

export function brandLogoPatchUpdate(patch: ReturnType<typeof brandLogoPatchSchema.parse>) {
  const fields = (["name", "active", "sort_order"] as const).filter((field) => patch[field] !== undefined);
  return {
    fields,
    values: fields.map((field) => field === "active" ? (patch[field] ? 1 : 0) : patch[field])
  };
}

export const listBrandLogos: Handler<Env> = async (req, res) => {
  if (!getAuthenticatedUser(req)) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const storage = await brandLogoStorage(req.env);
  const rows = await req.env.DB.prepare(listQuery(storage)).all<BrandLogoRow>();
  res.json({ brand_logos: rows.results.map(brandLogoResponse) });
};

export const createBrandLogo: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const input = await parseJson(req, brandLogoInputSchema);
  const storage = await brandLogoStorage(req.env);
  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  const active = input.active ? 1 : 0;

  const insert = storage.kind === "legacy"
    ? req.env.DB.prepare(
      `INSERT INTO brand_logos (id, name, logo_data_url, hidden, created_by, created_at)
       SELECT ?, ?, ?, ?, ?, ?
       WHERE ? = 0 OR (SELECT COUNT(*) FROM brand_logos WHERE hidden = 0) < ?`
    ).bind(id, input.name, input.data_url, active ? 0 : 1, actor.id, at, active, MAX_ACTIVE_BRAND_LOGOS)
    : req.env.DB.prepare(
      `INSERT INTO brand_logos (id, name, data_url, sort_order, active, created_at)
       SELECT ?, ?, ?, ?, ?, ?
       WHERE ? = 0 OR (SELECT COUNT(*) FROM brand_logos WHERE active = 1) < ?`
    ).bind(id, input.name, input.data_url, input.sort_order, active, at, active, MAX_ACTIVE_BRAND_LOGOS);
  const results = await req.env.DB.batch([
    insert,
    auditAfterChange(req.env, {
      userId: actor.id,
      action: "brand_logo.create",
      entityId: id,
      metadata: { name: input.name, sort_order: input.sort_order, active: input.active },
      at
    })
  ]);
  if ((results[0]?.meta.changes ?? 0) !== 1) {
    throw new BlazeError(409, "At most 7 brand logos may be active", { code: "BRAND_LOGO_ACTIVE_CAP" });
  }

  const row = await req.env.DB.prepare(oneQuery(storage)).bind(id).first<BrandLogoRow>();
  res.status(201).json(row ? brandLogoResponse(row) : { id });
};

export const patchBrandLogo: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const input = await parseJson(req, brandLogoPatchSchema);
  const storage = await brandLogoStorage(req.env);
  if (storage.kind === "legacy" && input.sort_order !== undefined) {
    throw new BlazeError(409, "This local brand-logo schema does not support ordering", { code: "BRAND_LOGO_ORDER_UNSUPPORTED" });
  }
  const existing = await req.env.DB.prepare(oneQuery(storage)).bind(input.id).first<BrandLogoRow>();
  if (!existing) throw new BlazeError(404, "Brand logo not found", { code: "BRAND_LOGO_NOT_FOUND" });

  const update = brandLogoPatchUpdate(input);
  const active = input.active === undefined ? existing.active === 1 : input.active;
  const needsActiveCap = active && existing.active === 0;
  const at = new Date().toISOString();
  const assignments = storage.kind === "legacy"
    ? [
      ...(input.name !== undefined ? ["name = ?"] : []),
      ...(input.active !== undefined ? ["hidden = ?"] : [])
    ]
    : update.fields.map((field) => `${field} = ?`);
  const values = storage.kind === "legacy"
    ? [
      ...(input.name !== undefined ? [input.name] : []),
      ...(input.active !== undefined ? [input.active ? 0 : 1] : [])
    ]
    : update.values;
  const updateStatement = assignments.length > 0
    ? storage.kind === "legacy"
      ? req.env.DB.prepare(
        `UPDATE brand_logos SET ${assignments.join(", ")}
         WHERE id = ? AND (? = 0 OR (SELECT COUNT(*) FROM brand_logos WHERE hidden = 0) < ?)`
      ).bind(...values, input.id, needsActiveCap ? 1 : 0, MAX_ACTIVE_BRAND_LOGOS)
      : req.env.DB.prepare(
        `UPDATE brand_logos SET ${assignments.join(", ")}
         WHERE id = ? AND (? = 0 OR (SELECT COUNT(*) FROM brand_logos WHERE active = 1) < ?)`
      ).bind(...values, input.id, needsActiveCap ? 1 : 0, MAX_ACTIVE_BRAND_LOGOS)
    : null;
  const results = await req.env.DB.batch([
    ...(updateStatement ? [updateStatement] : []),
    auditAfterChange(req.env, {
      userId: actor.id,
      action: "brand_logo.update",
      entityId: input.id,
      metadata: { name: input.name ?? existing.name, sort_order: input.sort_order ?? existing.sort_order, active },
      at
    })
  ]);
  if (updateStatement && (results[0]?.meta.changes ?? 0) !== 1) {
    throw new BlazeError(409, "At most 7 brand logos may be active", { code: "BRAND_LOGO_ACTIVE_CAP" });
  }

  const row = await req.env.DB.prepare(oneQuery(storage)).bind(input.id).first<BrandLogoRow>();
  res.json(row ? brandLogoResponse(row) : { id: input.id });
};

export const removeBrandLogo: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  if (actor.role !== "admin") throw new BlazeError(403, "Only admins can remove brand logos", { code: "INSUFFICIENT_PERMISSIONS" });
  const id = req.params.id;
  const storage = await brandLogoStorage(req.env);
  const existing = await req.env.DB.prepare(
    storage.kind === "legacy"
      ? "SELECT id, name, CASE WHEN hidden = 1 THEN 0 ELSE 1 END AS active FROM brand_logos WHERE id = ?"
      : "SELECT id, name, active FROM brand_logos WHERE id = ?"
  ).bind(id).first<Pick<BrandLogoRow, "id" | "name" | "active">>();
  if (!existing) throw new BlazeError(404, "Brand logo not found", { code: "BRAND_LOGO_NOT_FOUND" });
  const references = await req.env.DB.prepare(
    "SELECT COUNT(*) AS count FROM sales WHERE json_valid(sales.logo_ids) = 1 AND EXISTS (SELECT 1 FROM json_each(sales.logo_ids) WHERE json_each.value = ?)"
  ).bind(id).first<{ count: number }>();
  const referenceCount = Number(references?.count ?? 0);
  const used = referenceCount > 0;
  const at = new Date().toISOString();
  await req.env.DB.batch([
    used
      ? storage.kind === "legacy"
        ? req.env.DB.prepare("UPDATE brand_logos SET hidden = 1 WHERE id = ?").bind(id)
        : req.env.DB.prepare("UPDATE brand_logos SET active = 0 WHERE id = ?").bind(id)
      : req.env.DB.prepare("DELETE FROM brand_logos WHERE id = ?").bind(id),
    auditAfterChange(req.env, {
      userId: actor.id,
      action: "brand_logo.remove",
      entityId: id,
      metadata: { name: existing.name, outcome: used ? "hidden" : "deleted", reference_count: referenceCount },
      at
    })
  ]);
  res.json({
    ok: true,
    outcome: used ? "hidden" : "deleted",
    message: used
      ? "Used on past bills, so it was hidden. Existing bills keep this logo."
      : "Brand logo removed."
  });
};

export function brandLogosRouter(): Router<Env> {
  const router = new Router<Env>();
  router.get("/", requireAuth, listBrandLogos);
  router.post("/", requireAuth, requireRole("admin"), createBrandLogo);
  router.patch("/", requireAuth, requireRole("admin"), patchBrandLogo);
  router.delete("/:id", requireAuth, requireRole("admin"), removeBrandLogo);
  return router;
}
