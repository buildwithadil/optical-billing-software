import { describe, expect, test, vi } from "vitest";
import worker from "../index";
import { wrapD1Database } from "./d1-meta";
import type { Env } from "../types";

const userId = "00000000-0000-4000-8000-000000000001";

function database(role: "admin" | "shopkeeper") {
  const lastSeenAt = "2020-01-01T00:00:00.000Z";
  const sessionRow = {
    token_hash: "token-hash",
    user_id: userId,
    created_at: lastSeenAt,
    last_seen_at: lastSeenAt,
    expires_at: "2999-01-01T00:00:00.000Z",
    user_agent: null,
    id: userId,
    username: role,
    name: role === "admin" ? "Admin" : "Shopkeeper",
    role,
    active: 1
  };

  const prepare = vi.fn(() => {
    const statement = {
      bind: vi.fn(() => statement),
      first: vi.fn().mockResolvedValue(sessionRow),
      all: vi.fn().mockResolvedValue({
        results: [],
        meta: { rows_read: 7, rows_written: 0 }
      }),
      run: vi.fn().mockResolvedValue({
        results: [],
        meta: { rows_read: 1, rows_written: 2 }
      })
    };

    return statement;
  });

  return { DB: { prepare } } as unknown as Env;
}

async function request(env: Env) {
  return worker.fetch(
    new Request("https://example.test/api/auth/me", {
      headers: { Cookie: "optical_session=session-token" }
    }),
    env,
    {} as ExecutionContext
  );
}

describe("DEBUG_D1_META request instrumentation", () => {
  test("is absent by default for an authenticated admin", async () => {
    const response = await request(database("admin"));

    expect(response.status).toBe(200);
    expect(response.headers.has("X-D1-Rows-Read")).toBe(false);
    expect(response.headers.has("X-D1-Rows-Written")).toBe(false);
  });

  test("stays absent for a shopkeeper even when enabled", async () => {
    const env = database("shopkeeper");
    env.DEBUG_D1_META = "1";

    const response = await request(env);

    expect(response.status).toBe(200);
    expect(response.headers.has("X-D1-Rows-Read")).toBe(false);
    expect(response.headers.has("X-D1-Rows-Written")).toBe(false);
  });

  test("adds summed D1 metadata headers for an enabled admin", async () => {
    const env = database("admin");
    env.DEBUG_D1_META = "1";

    const response = await request(env);

    expect(response.status).toBe(200);
    expect(response.headers.get("X-D1-Rows-Read")).toBe("8");
    expect(response.headers.get("X-D1-Rows-Written")).toBe("2");
    expect(response.headers.get("Set-Cookie")).toContain("optical_session");
    await expect(response.json()).resolves.toEqual({
      user: { id: userId, username: "admin", name: "Admin", role: "admin" },
      shops: []
    });
  });

  test("sums metadata from each result in a batch", async () => {
    const statement = {
      bind: vi.fn(() => statement)
    };
    const database = {
      prepare: vi.fn(() => statement),
      batch: vi.fn().mockResolvedValue([
        { results: [], meta: { rows_read: 3, rows_written: 0 } },
        { results: [], meta: { rows_read: 0, rows_written: 4 } }
      ])
    };
    const totals = { rowsRead: 0, rowsWritten: 0 };
    const wrapped = wrapD1Database(database as never, totals);

    await wrapped.batch([wrapped.prepare("UPDATE test SET value = ?").bind("value")]);

    expect(totals).toEqual({ rowsRead: 3, rowsWritten: 4 });
  });
});
