import { BlazeError, Router } from "blazefw";
import type { Handler } from "blazefw";
import { auditQuerySchema } from "../../shared/schemas";
import { parseQuery } from "../lib/http";
import { requireAuth, requireRole } from "../middleware/auth";
import { getAuthenticatedUser } from "../lib/session";
import type { Env } from "../types";

interface AuditRow {
  id: string;
  user_id: string | null;
  user_name: string | null;
  shop_id: string | null;
  shop_name: string | null;
  action: string;
  entity: string | null;
  entity_id: string | null;
  meta_json: string | null;
  at: string;
}

const listAudit: Handler<Env> = async (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });

  const query = parseQuery(req, auditQuerySchema);
  const limit = query.limit ?? 25;
  const offset = query.offset ?? 0;
  const where = ["1 = 1"];
  const values: string[] = [];
  if (query.from) { where.push("a.at >= ?"); values.push(`${query.from}T00:00:00.000Z`); }
  if (query.to) { where.push("a.at <= ?"); values.push(`${query.to}T23:59:59.999Z`); }
  if (query.action) { where.push("a.action LIKE ?"); values.push(`%${query.action}%`); }
  if (query.user) { where.push("a.user_id = ?"); values.push(query.user); }
  const rows = await req.env.DB.prepare(
    `SELECT a.id, a.user_id, u.name AS user_name, a.shop_id, s.name AS shop_name,
            a.action, a.entity, a.entity_id, a.meta_json, a.at
     FROM audit_log AS a
     LEFT JOIN users AS u ON u.id = a.user_id
     LEFT JOIN shops AS s ON s.id = a.shop_id
     WHERE ${where.join(" AND ")}
     ORDER BY a.at DESC
     LIMIT ? OFFSET ?`
  ).bind(...values, limit, offset).all<AuditRow>();

  res.json({ audit: rows.results, next_cursor: rows.results.length === limit ? String(offset + limit) : null });
};

export function auditRouter(): Router<Env> {
  const router = new Router<Env>();
  router.get("/", requireAuth, requireRole("admin"), listAudit);
  return router;
}
