import { BlazeRequest } from "blazefw";
import { afterEach, describe, expect, test, vi } from "vitest";
import { sha256Hex } from "./crypto";
import { loadRequestSession, SESSION_REFRESH_INTERVAL_SECONDS } from "./session";
import type { Env } from "../types";

const tokenHash = "token-hash";
const userId = "00000000-0000-4000-8000-000000000001";

function database(row: Record<string, unknown> | null) {
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const prepare = vi.fn((sql: string) => {
    const statement = {
      sql,
      values: [] as unknown[],
      bind(...values: unknown[]) {
        statement.values = values;
        return statement;
      },
      first: vi.fn().mockResolvedValue(row),
      run: vi.fn().mockResolvedValue({ meta: { changes: 1 } })
    };
    statements.push(statement);
    return statement;
  });
  return { env: { DB: { prepare } } as unknown as Env, prepare, statements };
}

function request(env: Env, token = "session-token") {
  return new BlazeRequest(
    new Request("https://example.test/api/me", { headers: { Cookie: `optical_session=${token}` } }),
    env,
    {} as ExecutionContext
  );
}

function response() {
  return { cookie: vi.fn() };
}

function sessionRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    token_hash: tokenHash,
    user_id: userId,
    created_at: "2026-10-19T00:00:00.000Z",
    last_seen_at: "2026-10-19T10:00:00.000Z",
    expires_at: "2026-10-26T10:00:00.000Z",
    user_agent: null,
    id: userId,
    username: "admin",
    name: "Admin",
    role: "admin",
    active: 1,
    ...overrides
  };
}

describe("request session refresh", () => {
  afterEach(() => vi.useRealTimers());

  test("does not write on a normal authenticated request", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-19T10:10:00.000Z"));
    const db = database(sessionRow());

    const loaded = await loadRequestSession(request(db.env), response() as never);

    expect(loaded?.user.username).toBe("admin");
    expect(db.prepare).toHaveBeenCalledTimes(1);
    expect(db.statements[0]?.sql).toContain("SELECT s.token_hash");
  });

  test(`refreshes expiry after ${SESSION_REFRESH_INTERVAL_SECONDS / 60} minutes`, async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-19T10:15:00.000Z"));
    const db = database(sessionRow());

    const loaded = await loadRequestSession(request(db.env), response() as never);

    expect(loaded?.expiresAt).toBe("2026-10-26T10:15:00.000Z");
    expect(db.prepare).toHaveBeenCalledTimes(2);
    expect(db.statements[1]?.sql).toBe("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?");
    expect(db.statements[1]?.values).toEqual(["2026-10-19T10:15:00.000Z", "2026-10-26T10:15:00.000Z", await sha256Hex("session-token")]);
  });

  test("rejects revoked sessions without deleting them", async () => {
    const db = database(sessionRow({ active: 0 }));

    await expect(loadRequestSession(request(db.env), response() as never)).resolves.toBeNull();

    expect(db.prepare).toHaveBeenCalledTimes(1);
  });

  test("rejects expired sessions and removes only the presented token", async () => {
    const db = database(sessionRow({ expires_at: "2026-10-19T09:00:00.000Z" }));

    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-19T10:00:00.000Z"));
    await expect(loadRequestSession(request(db.env), response() as never)).resolves.toBeNull();

    expect(db.prepare).toHaveBeenCalledTimes(2);
    expect(db.statements[1]?.sql).toBe("DELETE FROM sessions WHERE token_hash = ?");
    expect(db.statements[1]?.values).toEqual([await sha256Hex("session-token")]);
  });
});
