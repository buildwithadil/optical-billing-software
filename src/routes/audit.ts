import { BlazeError, Router } from "blazefw";
import type { Handler } from "blazefw";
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

  const rows = await req.env.DB
    .prepare(
      `SELECT a.id, a.user_id, u.name AS user_name, a.shop_id, s.name AS shop_name,
              a.action, a.entity, a.entity_id, a.meta_json, a.at
       FROM audit_log AS a
       LEFT JOIN users AS u ON u.id = a.user_id
       LEFT JOIN shops AS s ON s.id = a.shop_id
       ORDER BY a.at DESC
       LIMIT 100`
    )
    .all<AuditRow>();

  res.json({ audit: rows.results });
};

export function auditRouter(): Router<Env> {
  const router = new Router<Env>();
  router.get("/", requireAuth, requireRole("admin"), listAudit);
  return router;
}
