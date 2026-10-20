import { BlazeError, Router } from "blazefw";
import type { Handler } from "blazefw";
import {
  userCreateSchema,
  userPatchSchema,
  createUserResetPasswordSchema,
  userShopsSchema,
  billerListQuerySchema
} from "../../shared/schemas";
import { requireAuth, requireRole } from "../middleware/auth";
import { auditStatement } from "../lib/audit";
import { hashPassword } from "../lib/crypto";
import { parseJson, parseQuery } from "../lib/http";
import { getAuthenticatedUser } from "../lib/session";
import type { Role } from "../lib/session";
import type { Env } from "../types";

interface UserRow {
  id: string;
  username: string;
  name: string;
  role: Role;
  active: number;
  created_at: string;
  last_login_at: string | null;
}

interface UserShopRow {
  user_id: string;
  shop_id: string;
}

interface BillerRow {
  id: string;
  name: string;
  role: Role;
}

async function loadUser(env: Env, id: string): Promise<UserRow | null> {
  return env.DB
    .prepare("SELECT id, username, name, role, active, created_at, last_login_at FROM users WHERE id = ?")
    .bind(id)
    .first<UserRow>();
}

async function loadUserShopIds(env: Env): Promise<Map<string, string[]>> {
  const rows = await env.DB.prepare("SELECT user_id, shop_id FROM user_shops LIMIT 1000").all<UserShopRow>();
  const map = new Map<string, string[]>();
  for (const row of rows.results) {
    const ids = map.get(row.user_id) ?? [];
    ids.push(row.shop_id);
    map.set(row.user_id, ids);
  }
  return map;
}

function adminUser(row: UserRow, shopIds: Map<string, string[]>) {
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    role: row.role,
    active: row.active === 1,
    created_at: row.created_at,
    last_login_at: row.last_login_at,
    shop_ids: shopIds.get(row.id) ?? []
  };
}

async function validateShopIds(env: Env, shopIds: string[]): Promise<void> {
  const rows = await env.DB.prepare("SELECT id FROM shops WHERE active = 1 LIMIT 100").all<{ id: string }>();
  const available = new Set(rows.results.map((row) => row.id));
  if (shopIds.some((shopId) => !available.has(shopId))) {
    throw new BlazeError(422, "One or more shops are unavailable", { code: "INVALID_SHOP_ASSIGNMENT" });
  }
}

function requireShopkeeperAssignment(role: Role, shopIds: string[]): void {
  if (role === "shopkeeper" && shopIds.length < 1) {
    throw new BlazeError(422, "A shopkeeper must be assigned to at least one active shop", {
      code: "SHOP_ASSIGNMENT_REQUIRED",
      fields: { shop_ids: "Select at least one shop" }
    });
  }
}

const listUsers: Handler<Env> = async (req, res) => {
  const rows = await req.env.DB
    .prepare(
      `SELECT id, username, name, role, active, created_at, last_login_at
       FROM users
       ORDER BY username COLLATE NOCASE
       LIMIT 100`
    )
    .all<UserRow>();
  const shopIds = await loadUserShopIds(req.env);
  res.json({ users: rows.results.map((row) => adminUser(row, shopIds)) });
};

export const listBillers: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const { shop_id: shopId } = parseQuery(req, billerListQuerySchema);
  const shop = actor.role === "admin"
    ? await req.env.DB.prepare("SELECT id FROM shops WHERE id = ? AND active = 1").bind(shopId).first<{ id: string }>()
    : await req.env.DB.prepare(
      `SELECT s.id
       FROM shops AS s
       INNER JOIN user_shops AS access ON access.shop_id = s.id
       WHERE s.id = ? AND s.active = 1 AND access.user_id = ?`
    ).bind(shopId, actor.id).first<{ id: string }>();
  if (!shop) throw new BlazeError(403, "You do not have access to this shop", { code: "SHOP_ACCESS_DENIED" });

  const rows = await req.env.DB.prepare(
    `SELECT u.id, u.name, u.role
     FROM users AS u
     WHERE u.active = 1
       AND (u.role = 'admin' OR EXISTS (
         SELECT 1 FROM user_shops AS assigned
         WHERE assigned.user_id = u.id AND assigned.shop_id = ?
       ))
     ORDER BY CASE WHEN u.id = ? THEN 0 ELSE 1 END, u.name COLLATE NOCASE, u.id
     LIMIT 100`
  ).bind(shopId, actor.id).all<BillerRow>();
  res.json({ billers: rows.results });
};

const createUser: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const input = await parseJson(req, userCreateSchema);
  const shopIds = [...new Set(input.shop_ids)];
  requireShopkeeperAssignment(input.role, shopIds);
  await validateShopIds(req.env, shopIds);

  const existing = await req.env.DB.prepare("SELECT id FROM users WHERE username = ?").bind(input.username).first<{ id: string }>();
  if (existing) throw new BlazeError(409, "Username is already in use", { code: "USERNAME_TAKEN" });

  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  const passwordHash = await hashPassword(input.password);
  const statements: D1PreparedStatement[] = [
    req.env.DB
      .prepare(
        `INSERT INTO users (id, username, name, role, password_hash, active, created_at)
         VALUES (?, ?, ?, ?, ?, 1, ?)`
      )
      .bind(id, input.username, input.name, input.role, passwordHash, at),
     ...shopIds.map((shopId) => req.env.DB.prepare("INSERT OR IGNORE INTO user_shops (user_id, shop_id) VALUES (?, ?)").bind(id, shopId)),
    auditStatement(req.env, {
      userId: actor.id,
      action: "user.create",
      entity: "users",
      entityId: id,
       metadata: { username: input.username, role: input.role, shopCount: shopIds.length },
      at
    })
  ];

  await req.env.DB.batch(statements);
  const row = await loadUser(req.env, id);
  res.status(201).json(row ? adminUser(row, new Map([[id, shopIds]])) : { id });
};

export const patchUser: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const input = await parseJson(req, userPatchSchema);
  const existing = await loadUser(req.env, input.id);
  if (!existing) throw new BlazeError(404, "User not found", { code: "USER_NOT_FOUND" });

  const shopIds = await loadUserShopIds(req.env);
  const nextRole = input.role ?? existing.role;
  if (input.role !== undefined) requireShopkeeperAssignment(input.role, shopIds.get(existing.id) ?? []);
  const name = input.name ?? existing.name;
  const active = input.active === undefined ? existing.active : input.active ? 1 : 0;
  const at = new Date().toISOString();

  const fields = (["name", "role", "active"] as const).filter((field) => input[field] !== undefined);
  const values = fields.map((field) => field === "active" ? (input.active ? 1 : 0) : input[field]);
  const statements: D1PreparedStatement[] = [
    ...(fields.length ? [req.env.DB.prepare(`UPDATE users SET ${fields.map((field) => `${field} = ?`).join(", ")} WHERE id = ?`).bind(...values, input.id)] : []),
    ...(active === 0 ? [req.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(input.id)] : []),
    auditStatement(req.env, {
      userId: actor.id,
      action: input.active === false ? "user.deactivate" : "user.update",
      entity: "users",
      entityId: input.id,
      metadata: { name, role: nextRole, active: active === 1, sessionsRevoked: active === 0 },
      at
    })
  ];
  await req.env.DB.batch(statements);

  const row = await loadUser(req.env, input.id);
  const currentShopIds = await loadUserShopIds(req.env);
  res.json(row ? adminUser(row, currentShopIds) : { id: input.id });
};

export const resetPassword: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const user = await loadUser(req.env, req.params.id);
  if (!user) throw new BlazeError(404, "User not found", { code: "USER_NOT_FOUND" });
  const input = await parseJson(req, createUserResetPasswordSchema(user.role));

  const at = new Date().toISOString();
  const passwordHash = await hashPassword(input.password);
  await req.env.DB.batch([
    req.env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(passwordHash, user.id),
    req.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id),
    auditStatement(req.env, {
      userId: actor.id,
      action: "user.password_reset",
      entity: "users",
      entityId: user.id,
      metadata: { username: user.username, sessionsRevoked: true },
      at
    })
  ]);

  res.json({ ok: true });
};

const assignShops: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const user = await loadUser(req.env, req.params.id);
  if (!user) throw new BlazeError(404, "User not found", { code: "USER_NOT_FOUND" });
  const input = await parseJson(req, userShopsSchema);
  const shopIds = [...new Set(input.shop_ids)];
  requireShopkeeperAssignment(user.role, shopIds);
  await validateShopIds(req.env, shopIds);

  const at = new Date().toISOString();
  const statements: D1PreparedStatement[] = [
    req.env.DB.prepare("DELETE FROM user_shops WHERE user_id = ?").bind(user.id),
     ...shopIds.map((shopId) => req.env.DB.prepare("INSERT OR IGNORE INTO user_shops (user_id, shop_id) VALUES (?, ?)").bind(user.id, shopId)),
    auditStatement(req.env, {
      userId: actor.id,
      action: "user.shops.update",
      entity: "user_shops",
      entityId: user.id,
       metadata: { username: user.username, shopCount: shopIds.length },
      at
    })
  ];
  await req.env.DB.batch(statements);
  res.json({ ok: true, user_id: user.id, shop_ids: shopIds });
};

const revokeSessions: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const user = await loadUser(req.env, req.params.id);
  if (!user) throw new BlazeError(404, "User not found", { code: "USER_NOT_FOUND" });
  const at = new Date().toISOString();
  await req.env.DB.batch([
    req.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id),
    auditStatement(req.env, {
      userId: actor.id,
      action: "user.sessions.revoke",
      entity: "sessions",
      entityId: user.id,
      metadata: { username: user.username },
      at
    })
  ]);
  res.json({ ok: true });
};

export function usersRouter(): Router<Env> {
  const router = new Router<Env>();
  router.get("/billers", requireAuth, listBillers);
  router.get("/", requireAuth, requireRole("admin"), listUsers);
  router.post("/", requireAuth, requireRole("admin"), createUser);
  router.patch("/", requireAuth, requireRole("admin"), patchUser);
  router.post("/:id/reset-password", requireAuth, requireRole("admin"), resetPassword);
  router.put("/:id/shops", requireAuth, requireRole("admin"), assignShops);
  router.post("/:id/revoke-sessions", requireAuth, requireRole("admin"), revokeSessions);
  return router;
}
