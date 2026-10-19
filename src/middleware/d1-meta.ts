import type { BlazeRequest, Handler } from "blazefw";
import { getAuthenticatedUser } from "../lib/session";
import type { Env } from "../types";

export interface D1MetaTotals {
  rowsRead: number;
  rowsWritten: number;
}

function addMeta(totals: D1MetaTotals, result: unknown): void {
  if (typeof result !== "object" || result === null) return;

  const meta = (result as { meta?: unknown }).meta;
  if (typeof meta !== "object" || meta === null) return;

  const rowsRead = (meta as { rows_read?: unknown }).rows_read;
  const rowsWritten = (meta as { rows_written?: unknown }).rows_written;

  if (typeof rowsRead === "number" && Number.isFinite(rowsRead) && rowsRead >= 0) {
    totals.rowsRead += rowsRead;
  }
  if (typeof rowsWritten === "number" && Number.isFinite(rowsWritten) && rowsWritten >= 0) {
    totals.rowsWritten += rowsWritten;
  }
}

const wrappedStatements = new WeakMap<object, D1PreparedStatement>();

function unwrapStatement(statement: D1PreparedStatement): D1PreparedStatement {
  return wrappedStatements.get(statement as object) ?? statement;
}

function wrapStatement(statement: D1PreparedStatement, totals: D1MetaTotals): D1PreparedStatement {
  const proxy = new Proxy(statement, {
    get(target, property) {
      if (property === "bind") {
        const bind = Reflect.get(target, property, target) as (...values: unknown[]) => D1PreparedStatement;
        return (...values: unknown[]) => wrapStatement(bind.apply(target, values), totals);
      }

      if (property === "run" || property === "all") {
        const method = Reflect.get(target, property, target) as (...args: unknown[]) => Promise<unknown>;
        return async (...args: unknown[]) => {
          const result = await method.apply(target, args);
          addMeta(totals, result);
          return result;
        };
      }

      // D1's first() and raw() APIs return row data rather than D1Result, so
      // Workers does not expose rows_read/rows_written for those calls.
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });

  wrappedStatements.set(proxy, statement);
  return proxy;
}

function wrapSession(session: D1DatabaseSession, totals: D1MetaTotals): D1DatabaseSession {
  return new Proxy(session, {
    get(target, property) {
      if (property === "prepare") {
        const prepare = Reflect.get(target, property, target) as (query: string) => D1PreparedStatement;
        return (query: string) => wrapStatement(prepare.call(target, query), totals);
      }

      if (property === "batch") {
        const batch = Reflect.get(target, property, target) as (statements: D1PreparedStatement[]) => Promise<D1Result[]>;
        return async (statements: D1PreparedStatement[]) => {
          const results = await batch.call(target, statements.map(unwrapStatement));
          results.forEach((result) => addMeta(totals, result));
          return results;
        };
      }

      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  }) as D1DatabaseSession;
}

export function wrapD1Database(database: D1Database, totals: D1MetaTotals): D1Database {
  return new Proxy(database, {
    get(target, property) {
      if (property === "prepare") {
        const prepare = Reflect.get(target, property, target) as (query: string) => D1PreparedStatement;
        return (query: string) => wrapStatement(prepare.call(target, query), totals);
      }

      if (property === "batch") {
        const batch = Reflect.get(target, property, target) as (statements: D1PreparedStatement[]) => Promise<D1Result[]>;
        return async (statements: D1PreparedStatement[]) => {
          const results = await batch.call(target, statements.map(unwrapStatement));
          results.forEach((result) => addMeta(totals, result));
          return results;
        };
      }

      if (property === "withSession") {
        const withSession = Reflect.get(target, property, target) as (...args: unknown[]) => D1DatabaseSession;
        return (...args: unknown[]) => wrapSession(withSession.apply(target, args), totals);
      }

      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    }
  }) as D1Database;
}

function addD1MetaHeaders(response: Response, req: BlazeRequest<Env>, totals: D1MetaTotals): Response {
  if (getAuthenticatedUser(req)?.role !== "admin") return response;

  const headers = new Headers(response.headers);
  headers.set("X-D1-Rows-Read", String(totals.rowsRead));
  headers.set("X-D1-Rows-Written", String(totals.rowsWritten));

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export const d1MetaMiddleware: Handler<Env> = (req, res, next) => {
  if (req.env.DEBUG_D1_META !== "1") {
    next();
    return;
  }

  const totals: D1MetaTotals = { rowsRead: 0, rowsWritten: 0 };
  req.env = { ...req.env, DB: wrapD1Database(req.env.DB, totals) };
  res.onSend((response) => addD1MetaHeaders(response, req, totals));
  next();
};
