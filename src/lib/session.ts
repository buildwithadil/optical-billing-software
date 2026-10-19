import type { BlazeRequest, BlazeResponse } from "blazefw";
import type { Env } from "../types";
import { sha256Hex } from "./crypto";

export const SESSION_COOKIE_NAME = "optical_session";
export const ADMIN_SESSION_SECONDS = 7 * 24 * 60 * 60;
export const SHOPKEEPER_SESSION_SECONDS = 30 * 24 * 60 * 60;
export const SESSION_REFRESH_INTERVAL_SECONDS = 15 * 60;

export type Role = "admin" | "shopkeeper";

export interface AuthUser {
  id: string;
  username: string;
  name: string;
  role: Role;
}

export interface AuthenticatedRequest<E> extends BlazeRequest<E> {
  user: AuthUser;
}

interface SessionRow {
  token_hash: string;
  user_id: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  user_agent: string | null;
  id: string;
  username: string;
  name: string;
  role: Role;
  active: number;
}

export interface RequestSession {
  token: string;
  tokenHash: string;
  user: AuthUser;
  expiresAt: string;
}

export function sessionDurationSeconds(role: Role): number {
  return role === "admin" ? ADMIN_SESSION_SECONDS : SHOPKEEPER_SESSION_SECONDS;
}

export function sessionCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: true,
    sameSite: "Strict" as const,
    path: "/",
    maxAge
  };
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;

  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;

    const key = part.slice(0, separator).trim();
    if (key !== name) continue;

    return decodeURIComponent(part.slice(separator + 1).trim());
  }

  return null;
}

export function publicUser(user: AuthUser) {
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role
  };
}

export async function loadRequestSession(
  req: BlazeRequest<Env>,
  res: BlazeResponse
): Promise<RequestSession | null> {
  const token = readCookie(req.header("Cookie"), SESSION_COOKIE_NAME);
  if (!token) return null;

  const tokenHash = await sha256Hex(token);
  const row = await req.env.DB
    .prepare(
      `SELECT s.token_hash, s.user_id, s.created_at, s.last_seen_at, s.expires_at, s.user_agent,
              u.id, u.username, u.name, u.role, u.active
       FROM sessions AS s
       INNER JOIN users AS u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .bind(tokenHash)
    .first<SessionRow>();

  const now = new Date();
  const nowIso = now.toISOString();

  if (!row || row.active !== 1 || row.expires_at <= nowIso) {
    if (row && row.expires_at <= nowIso) {
      await req.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
    }
    return null;
  }

  const role = row.role === "admin" ? "admin" : "shopkeeper";
  const expiresAt = new Date(now.getTime() + sessionDurationSeconds(role) * 1000).toISOString();
  const lastSeenAt = Date.parse(row.last_seen_at);
  const refreshDue = !Number.isFinite(lastSeenAt)
    || now.getTime() - lastSeenAt >= SESSION_REFRESH_INTERVAL_SECONDS * 1000;

  if (refreshDue) {
    await req.env.DB
      .prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?")
      .bind(nowIso, expiresAt, tokenHash)
      .run();
  }

  const user: AuthUser = {
    id: row.id,
    username: row.username,
    name: row.name,
    role
  };

  res.cookie(SESSION_COOKIE_NAME, token, sessionCookieOptions(sessionDurationSeconds(role)));

  return { token, tokenHash, user, expiresAt: refreshDue ? expiresAt : row.expires_at };
}

export function setAuthenticatedUser(req: BlazeRequest<Env>, user: AuthUser): void {
  const authenticated = req as AuthenticatedRequest<Env>;
  authenticated.user = user;
}

export function getAuthenticatedUser(req: BlazeRequest<Env>): AuthUser | null {
  const authenticated = req as Partial<AuthenticatedRequest<Env>>;
  return authenticated.user ?? null;
}
