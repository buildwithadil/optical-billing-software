import { BlazeError, Router } from "blazefw";
import type { Handler } from "blazefw";
import {
  changePasswordInputSchema,
  loginInputSchema,
  setupInputSchema
} from "../../shared/schemas";
import { requireAuth, requireRole } from "../middleware/auth";
import { hashPassword, constantTimeEqualText, createRandomToken, sha256Hex, verifyPassword } from "../lib/crypto";
import { parseJson, jsonMeta } from "../lib/http";
import { passwordPolicyError } from "../lib/password-policy";
import {
  getAuthenticatedUser,
  loadRequestSession,
  publicUser,
  readCookie,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
  sessionDurationSeconds
} from "../lib/session";
import type { Role } from "../lib/session";
import type { Env } from "../types";

const INVALID_CREDENTIALS = "Invalid username or password";
const LOCKED_MESSAGE = "Too many attempts. Try again later.";

interface UserRow {
  id: string;
  username: string;
  name: string;
  role: Role;
  password_hash: string;
  active: number;
}

interface LoginAttemptRow {
  key: string;
  fail_count: number;
  locked_until: string | null;
  updated_at: string;
}

interface ShopRow {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
  state_code: string | null;
  phone: string | null;
  gstin: string | null;
  tax_inclusive: number;
  upi_vpa: string | null;
  upi_payee_name: string | null;
}

function throwInvalidCredentials(): never {
  throw new BlazeError(401, INVALID_CREDENTIALS, { code: "INVALID_CREDENTIALS" });
}

function nowIso(): string {
  return new Date().toISOString();
}

function futureIso(milliseconds: number): string {
  return new Date(Date.now() + milliseconds).toISOString();
}

async function userCount(env: Env): Promise<number> {
  const row = await env.DB.prepare("SELECT COUNT(*) AS count FROM users").first<{ count: number }>();
  return row?.count ?? 0;
}

async function findUser(env: Env, username: string): Promise<UserRow | null> {
  return env.DB
    .prepare(
      `SELECT id, username, name, role, password_hash, active
       FROM users
       WHERE username = ?`
    )
    .bind(username)
    .first<UserRow>();
}

async function loginAttempts(env: Env, keys: string[]): Promise<Map<string, LoginAttemptRow>> {
  const rows = await env.DB
    .prepare(
      `SELECT key, fail_count, locked_until, updated_at
       FROM login_attempts
       WHERE key = ? OR key = ?`
    )
    .bind(keys[0], keys[1])
    .all<LoginAttemptRow>();

  return new Map(rows.results.map((row) => [row.key, row]));
}

function loginKeys(username: string, ip: string): string[] {
  return [`u:${username.toLowerCase()}`, `ip:${ip || "unknown"}`];
}

function lockedAttempt(attempt: LoginAttemptRow | undefined, now: string): boolean {
  return Boolean(attempt?.locked_until && attempt.locked_until > now);
}

async function writeAudit(
  env: Env,
  userId: string | null,
  action: string,
  entity: string | null,
  entityId: string | null,
  metadata: Record<string, unknown>
): Promise<void> {
  await env.DB
    .prepare(
      `INSERT INTO audit_log
       (id, user_id, shop_id, action, entity, entity_id, meta_json, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      crypto.randomUUID(),
      userId,
      null,
      action,
      entity,
      entityId,
      jsonMeta(metadata),
      nowIso()
    )
    .run();
}

async function recordLoginFailure(
  env: Env,
  keys: string[],
  attempts: Map<string, LoginAttemptRow>,
  username: string,
  ip: string,
  reason: string
): Promise<void> {
  const now = nowIso();
  const statements = keys.map((key) => {
    const previous = attempts.get(key);
    const wasLocked = Boolean(previous?.locked_until && previous.locked_until <= now);
    const failCount = wasLocked ? 1 : (previous?.fail_count ?? 0) + 1;
    const lockedUntil = failCount >= 5 ? futureIso(15 * 60 * 1000) : null;

    return env.DB
      .prepare(
        `INSERT INTO login_attempts (key, fail_count, locked_until, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           fail_count = excluded.fail_count,
           locked_until = excluded.locked_until,
           updated_at = excluded.updated_at`
      )
      .bind(key, failCount, lockedUntil, now);
  });

  statements.push(
    env.DB
      .prepare(
        `INSERT INTO audit_log
         (id, user_id, shop_id, action, entity, entity_id, meta_json, at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        null,
        null,
        "login_failed",
        "users",
        null,
        jsonMeta({ username, ip, reason }),
        now
      )
  );

  await env.DB.batch(statements);
}

function shopResponse(row: ShopRow) {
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

const setupStatus: Handler<Env> = async (req, res) => {
  res.json({ open: (await userCount(req.env)) === 0 && Boolean(req.env.SETUP_TOKEN) });
};

const setup: Handler<Env> = async (req, res) => {
  if ((await userCount(req.env)) !== 0) {
    throw new BlazeError(404, "Not Found", { code: "SETUP_CLOSED" });
  }

  if (!req.env.SETUP_TOKEN) {
    throw new BlazeError(404, "Not Found", { code: "SETUP_CLOSED" });
  }

  const input = await parseJson(req, setupInputSchema);
  if (!constantTimeEqualText(input.setup_token, req.env.SETUP_TOKEN)) {
    throw new BlazeError(401, "Invalid setup token", { code: "INVALID_SETUP_TOKEN" });
  }

  const passwordError = passwordPolicyError("admin", input.password);
  if (passwordError) {
    throw new BlazeError(422, passwordError, { code: "PASSWORD_POLICY" });
  }

  const userId = crypto.randomUUID();
  const createdAt = nowIso();
  const passwordHash = await hashPassword(input.password);
  const results = await req.env.DB.batch([
    req.env.DB
      .prepare(
        `INSERT INTO users (id, username, name, role, password_hash, active, created_at)
         SELECT ?, ?, ?, 'admin', ?, 1, ?
         WHERE NOT EXISTS (SELECT 1 FROM users)`
      )
      .bind(userId, input.username, input.name, passwordHash, createdAt),
    req.env.DB
      .prepare(
        `INSERT INTO audit_log
         (id, user_id, shop_id, action, entity, entity_id, meta_json, at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?
         WHERE EXISTS (SELECT 1 FROM users WHERE id = ?)`
      )
      .bind(
        crypto.randomUUID(),
        userId,
        null,
        "setup",
        "users",
        userId,
        jsonMeta({ username: input.username }),
        createdAt,
        userId
      )
  ]);

  if ((results[0]?.meta.changes ?? 0) !== 1) {
    throw new BlazeError(404, "Not Found", { code: "SETUP_CLOSED" });
  }

  res.status(201).json({ ok: true });
};

const login: Handler<Env> = async (req, res) => {
  const input = await parseJson(req, loginInputSchema);
  const ip = req.ip || "unknown";
  const keys = loginKeys(input.username, ip);
  const attempts = await loginAttempts(req.env, keys);
  const now = nowIso();

  if (keys.some((key) => lockedAttempt(attempts.get(key), now))) {
    await writeAudit(req.env, null, "login_failed", "users", null, {
      username: input.username,
      ip,
      reason: "locked"
    });
    throw new BlazeError(429, LOCKED_MESSAGE, { code: "LOGIN_LOCKED" });
  }

  const user = await findUser(req.env, input.username);
  const candidateHash = user?.password_hash ?? (await hashPassword("invalid login password"));
  const passwordMatches = await verifyPassword(input.password, candidateHash);

  if (!user || user.active !== 1 || !passwordMatches) {
    await recordLoginFailure(req.env, keys, attempts, input.username, ip, "invalid_credentials");
    throwInvalidCredentials();
  }

  const role: Role = user.role === "admin" ? "admin" : "shopkeeper";
  const token = createRandomToken();
  const tokenHash = await sha256Hex(token);
  const createdAt = nowIso();
  const expiresAt = new Date(createdAt).getTime() + sessionDurationSeconds(role) * 1000;
  const expiresAtIso = new Date(expiresAt).toISOString();
  const userAgent = req.header("User-Agent")?.slice(0, 512) ?? null;

  await req.env.DB.batch([
    req.env.DB.prepare("DELETE FROM login_attempts WHERE key = ? OR key = ?").bind(keys[0], keys[1]),
    req.env.DB
      .prepare(
        `INSERT INTO sessions
         (token_hash, user_id, created_at, last_seen_at, expires_at, user_agent)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(tokenHash, user.id, createdAt, createdAt, expiresAtIso, userAgent),
    req.env.DB.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(createdAt, user.id),
    req.env.DB
      .prepare(
        `INSERT INTO audit_log
         (id, user_id, shop_id, action, entity, entity_id, meta_json, at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        user.id,
        null,
        "login",
        "users",
        user.id,
        jsonMeta({ username: user.username, ip }),
        createdAt
      )
  ]);

  res.cookie(SESSION_COOKIE_NAME, token, sessionCookieOptions(sessionDurationSeconds(role)));
  res.json({ user: publicUser({ id: user.id, username: user.username, name: user.name, role }) });
};

const logout: Handler<Env> = async (req, res) => {
  const token = readCookie(req.header("Cookie"), SESSION_COOKIE_NAME);
  const tokenHash = token ? await sha256Hex(token) : null;
  const session = tokenHash
    ? await req.env.DB.prepare("SELECT user_id FROM sessions WHERE token_hash = ?").bind(tokenHash).first<{ user_id: string }>()
    : null;

  await req.env.DB.batch([
    req.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash ?? ""),
    req.env.DB
      .prepare(
        `INSERT INTO audit_log
         (id, user_id, shop_id, action, entity, entity_id, meta_json, at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        session?.user_id ?? null,
        null,
        "logout",
        "sessions",
        tokenHash,
        jsonMeta({ ip: req.ip || "unknown" }),
        nowIso()
      )
  ]);

  res.cookie(SESSION_COOKIE_NAME, "", sessionCookieOptions(0));
  res.json({ ok: true });
};

const me: Handler<Env> = async (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) {
    throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  }

  const rows = user.role === "admin"
    ? await req.env.DB
        .prepare(
          `SELECT id, name, address, city, state, state_code, phone, gstin, tax_inclusive, upi_vpa, upi_payee_name
           FROM shops
           WHERE active = 1
           ORDER BY name COLLATE NOCASE LIMIT 200`
        )
        .all<ShopRow>()
    : await req.env.DB
        .prepare(
           `SELECT s.id, s.name, s.address, s.city, s.state_code, s.phone, s.gstin, s.tax_inclusive, s.state, s.upi_vpa, s.upi_payee_name
           FROM shops AS s
           INNER JOIN user_shops AS us ON us.shop_id = s.id
           WHERE us.user_id = ? AND s.active = 1
            ORDER BY s.name COLLATE NOCASE LIMIT 200`
        )
        .bind(user.id)
        .all<ShopRow>();

  res.json({
    user: publicUser(user),
    shops: rows.results.map(shopResponse)
  });
};

const session: Handler<Env> = async (req, res) => {
  const current = await loadRequestSession(req, res);
  res.json({ user: current ? publicUser(current.user) : null });
};

const changePassword: Handler<Env> = async (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) {
    throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  }

  const input = await parseJson(req, changePasswordInputSchema);
  const row = await req.env.DB
    .prepare("SELECT password_hash FROM users WHERE id = ? AND active = 1")
    .bind(user.id)
    .first<{ password_hash: string }>();

  if (!row || !(await verifyPassword(input.current_password, row.password_hash))) {
    throwInvalidCredentials();
  }

  const passwordError = passwordPolicyError(user.role, input.new_password);
  if (passwordError) {
    throw new BlazeError(422, passwordError, { code: "PASSWORD_POLICY" });
  }

  const changedAt = nowIso();
  const passwordHash = await hashPassword(input.new_password);
  await req.env.DB.batch([
    req.env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(passwordHash, user.id),
    req.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id),
    req.env.DB
      .prepare(
        `INSERT INTO audit_log
         (id, user_id, shop_id, action, entity, entity_id, meta_json, at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        crypto.randomUUID(),
        user.id,
        null,
        "password_change",
        "users",
        user.id,
         jsonMeta({ username: user.username, sessionsRevoked: true }),
        changedAt
      )
  ]);

  res.cookie(SESSION_COOKIE_NAME, "", sessionCookieOptions(0));
  res.json({ ok: true });
};

const adminCheck: Handler<Env> = (_req, res) => {
  res.json({ ok: true, role: "admin" });
};

export function authRouter(): Router<Env> {
  const router = new Router<Env>();

  router.get("/setup", setupStatus);
  router.post("/setup", setup);
  router.post("/login", login);
  router.post("/logout", logout);
  router.get("/session", session);
  router.get("/me", requireAuth, me);
  router.post("/change-password", requireAuth, changePassword);
  router.get("/admin-check", requireAuth, requireRole("admin"), adminCheck);

  return router;
}
