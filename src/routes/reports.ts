import { BlazeError, Router } from "blazefw";
import type { Handler } from "blazefw";
import { reportQuerySchema, duesQuerySchema } from "../../shared/schemas";
import { istDateRange } from "../lib/ist-date";
import { parseQuery } from "../lib/http";
import { requireAuth } from "../middleware/auth";
import { getAuthenticatedUser } from "../lib/session";
import type { Env } from "../types";

interface DueRow {
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  due_paise: number;
  sale_count: number;
}

export interface ShopReportRow {
  shop_id: string;
  shop_name: string;
  sale_count: number;
  total_billed_paise: number;
  cash_received_paise: number;
  upi_received_paise: number;
  refunds_paise: number;
  dues_collected_paise: number;
  balance_due_paise: number;
}

interface SalesReportRow {
  shop_id: string;
  shop_name: string;
  sale_count: number;
  total_billed_paise: number;
}

interface ShopNameRow { shop_id: string; shop_name: string; }

interface PaymentReportRow {
  shop_id: string;
  cash_received_paise: number;
  upi_received_paise: number;
  refunds_paise: number;
  dues_collected_paise: number;
}

interface DueReportRow {
  shop_id: string;
  balance_due_paise: number;
}

export function mergeReportRows(sales: SalesReportRow[], payments: PaymentReportRow[], dues: DueReportRow[], shops: ShopNameRow[] = []): ShopReportRow[] {
  const paymentByShop = new Map(payments.map((row) => [row.shop_id, row]));
  const dueByShop = new Map(dues.map((row) => [row.shop_id, row]));
  const shopIds = new Set([...sales.map((row) => row.shop_id), ...payments.map((row) => row.shop_id), ...dues.map((row) => row.shop_id)]);
  const names = new Map(shops.map((row) => [row.shop_id, row.shop_name]));
  return [...shopIds].map((shopId) => {
    const sale = sales.find((row) => row.shop_id === shopId);
    const payment = paymentByShop.get(shopId);
    const due = dueByShop.get(shopId);
    return {
      shop_id: shopId,
      shop_name: sale?.shop_name ?? names.get(shopId) ?? "",
      sale_count: sale?.sale_count ?? 0,
      total_billed_paise: sale?.total_billed_paise ?? 0,
      cash_received_paise: payment?.cash_received_paise ?? 0,
      upi_received_paise: payment?.upi_received_paise ?? 0,
      refunds_paise: payment?.refunds_paise ?? 0,
      dues_collected_paise: payment?.dues_collected_paise ?? 0,
      balance_due_paise: due?.balance_due_paise ?? 0
    };
  });
}

async function assertShopAccess(env: Env, userId: string, role: string, shopId: string): Promise<void> {
  if (role === "admin") return;
  const row = await env.DB.prepare("SELECT 1 AS assigned FROM user_shops WHERE user_id = ? AND shop_id = ? LIMIT 1").bind(userId, shopId).first<{ assigned: number }>();
  if (!row) throw new BlazeError(403, "Forbidden", { code: "SHOP_ACCESS_DENIED" });
}

function shopAccessBindings(actor: { id: string; role: string }, shopId: string | null): unknown[] {
  return [actor.role === "admin" ? 1 : 0, actor.id, shopId, shopId];
}

function accessibleShopPredicate(actor: { id: string; role: string }, alias: string, shopId: string | null): { sql: string; bindings: unknown[] } {
  const bindings: unknown[] = [];
  const clauses: string[] = [];
  if (shopId) {
    clauses.push(`${alias}.shop_id = ?`);
    bindings.push(shopId);
  }
  if (actor.role !== "admin") {
    clauses.push(`EXISTS (SELECT 1 FROM user_shops AS access WHERE access.user_id = ? AND access.shop_id = ${alias}.shop_id)`);
    bindings.push(actor.id);
  }
  return { sql: clauses.length ? ` AND ${clauses.join(" AND ")}` : "", bindings };
}

const daySummary: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const parsed = parseQuery(req, reportQuerySchema);
  const requestedDate = parsed.date ?? parsed.from ?? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const toDate = parsed.to ?? parsed.date ?? requestedDate;
  if (actor.role === "shopkeeper" && requestedDate !== toDate) throw new BlazeError(400, "Shopkeepers can view one report day at a time", { code: "DAY_ONLY" });
  const range = istDateRange(requestedDate, toDate);
  const shopId = parsed.shop ?? null;
  if (shopId) await assertShopAccess(req.env, actor.id, actor.role, shopId);

  const paymentScope = accessibleShopPredicate(actor, "s", shopId);
  const dueScope = accessibleShopPredicate(actor, "s", shopId);
  const salesSql = shopId
    ? `SELECT s.shop_id, sh.name AS shop_name, COUNT(*) AS sale_count, COALESCE(SUM(s.total_paise), 0) AS total_billed_paise
         FROM sales AS s INNER JOIN shops AS sh ON sh.id = s.shop_id
        WHERE s.status = 'active' AND s.shop_id = ? AND s.created_at >= ? AND s.created_at < ?
          ${actor.role === "shopkeeper" ? "AND EXISTS (SELECT 1 FROM user_shops AS access WHERE access.user_id = ? AND access.shop_id = s.shop_id)" : ""}
        GROUP BY s.shop_id, sh.name ORDER BY sh.name COLLATE NOCASE LIMIT 100`
    : `SELECT s.shop_id, sh.name AS shop_name, COUNT(*) AS sale_count, COALESCE(SUM(s.total_paise), 0) AS total_billed_paise
         FROM sales AS s INNER JOIN shops AS sh ON sh.id = s.shop_id
        WHERE s.status = 'active' AND s.created_at >= ? AND s.created_at < ?
          ${actor.role === "shopkeeper" ? "AND EXISTS (SELECT 1 FROM user_shops AS access WHERE access.user_id = ? AND access.shop_id = s.shop_id)" : ""}
        GROUP BY s.shop_id, sh.name ORDER BY sh.name COLLATE NOCASE LIMIT 100`;
  const salesBindings = shopId
    ? [shopId, range.from, range.to, ...(actor.role === "shopkeeper" ? [actor.id] : [])]
    : [range.from, range.to, ...(actor.role === "shopkeeper" ? [actor.id] : [])];
  const paymentSql = `SELECT s.shop_id,
         COALESCE(SUM(CASE WHEN p.kind <> 'refund' AND p.method = 'cash' THEN p.amount_paise ELSE 0 END), 0) AS cash_received_paise,
         COALESCE(SUM(CASE WHEN p.kind <> 'refund' AND p.method = 'upi' THEN p.amount_paise ELSE 0 END), 0) AS upi_received_paise,
         COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN p.amount_paise ELSE 0 END), 0) AS refunds_paise,
         COALESCE(SUM(CASE WHEN p.kind = 'balance' THEN p.amount_paise ELSE 0 END), 0) AS dues_collected_paise
        FROM payments AS p INDEXED BY idx_payments_date
        CROSS JOIN sales AS s ON s.id = p.sale_id
       WHERE p.received_at >= ? AND p.received_at < ?${paymentScope.sql}
       GROUP BY s.shop_id LIMIT 100`;
  const paymentBindings = [range.from, range.to, ...paymentScope.bindings];
  const dueBindings = [range.to, ...dueScope.bindings];

  const [sales, payments, dues, shops] = await Promise.all([
     req.env.DB.prepare(salesSql).bind(...salesBindings).all<Pick<ShopReportRow, "shop_id" | "shop_name" | "sale_count" | "total_billed_paise">>(),
     req.env.DB.prepare(paymentSql).bind(...paymentBindings).all<Pick<ShopReportRow, "shop_id" | "cash_received_paise" | "upi_received_paise" | "refunds_paise" | "dues_collected_paise">>(),
    req.env.DB.prepare(
       `SELECT s.shop_id, COALESCE(SUM(s.total_paise - COALESCE((SELECT SUM(CASE WHEN p.kind = 'refund' THEN -p.amount_paise ELSE p.amount_paise END)
         FROM payments AS p WHERE p.sale_id = s.id AND p.received_at < ?), 0)), 0) AS balance_due_paise
         FROM sales AS s WHERE s.status = 'active' AND s.created_at < ?${dueScope.sql}
       GROUP BY s.shop_id LIMIT 100`
      ).bind(...dueBindings).all<Pick<ShopReportRow, "shop_id" | "balance_due_paise">>(),
    req.env.DB.prepare(
      `SELECT id AS shop_id, name AS shop_name FROM shops
       WHERE (? = 1 OR EXISTS (SELECT 1 FROM user_shops AS access WHERE access.user_id = ? AND access.shop_id = shops.id))
         AND (? IS NULL OR id = ?) LIMIT 100`
    ).bind(...shopAccessBindings(actor, shopId)).all<ShopNameRow>()
  ]);

  const rows = mergeReportRows(sales.results, payments.results, dues.results, shops.results);
  const totals = rows.reduce((sum, row) => ({
    sale_count: sum.sale_count + row.sale_count,
    total_billed_paise: sum.total_billed_paise + row.total_billed_paise,
    cash_received_paise: sum.cash_received_paise + row.cash_received_paise,
    upi_received_paise: sum.upi_received_paise + row.upi_received_paise,
    refunds_paise: sum.refunds_paise + row.refunds_paise,
    dues_collected_paise: sum.dues_collected_paise + row.dues_collected_paise,
    balance_due_paise: sum.balance_due_paise + row.balance_due_paise
  }), { sale_count: 0, total_billed_paise: 0, cash_received_paise: 0, upi_received_paise: 0, refunds_paise: 0, dues_collected_paise: 0, balance_due_paise: 0 });
  res.json({ from: requestedDate, to: toDate, shops: rows, totals });
};

const todaySummary: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const query = parseQuery(req, duesQuerySchema);
  const shopId = query.shop;
  if (!shopId) throw new BlazeError(422, "An active shop is required", { code: "SHOP_REQUIRED" });
  await assertShopAccess(req.env, actor.id, actor.role, shopId);
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  const range = istDateRange(date, date);
  const row = await req.env.DB.prepare(
    `SELECT COALESCE(SUM(s.total_paise), 0) AS total_paise
     FROM sales AS s INNER JOIN shops AS sh ON sh.id = s.shop_id
     WHERE s.shop_id = ? AND sh.active = 1 AND s.status = 'active'
       AND s.created_at >= ? AND s.created_at < ?`
  ).bind(shopId, range.from, range.to).first<{ total_paise: number }>();
  res.json({ date, shop_id: shopId, total_paise: row?.total_paise ?? 0 });
};

const dues: Handler<Env> = async (req, res) => {
  const actor = getAuthenticatedUser(req);
  if (!actor) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  const query = parseQuery(req, duesQuerySchema);
  const shopId = query.shop ?? null;
  if (shopId) await assertShopAccess(req.env, actor.id, actor.role, shopId);
  const bindings = shopAccessBindings(actor, shopId);
  const rows = await req.env.DB.prepare(
      `SELECT customer_id, customer_name, customer_phone, SUM(balance_paise) AS due_paise, COUNT(*) AS sale_count
     FROM (SELECT s.customer_id, c.name AS customer_name, c.phone AS customer_phone,
       s.total_paise - COALESCE((SELECT SUM(CASE WHEN p.kind = 'refund' THEN -p.amount_paise ELSE p.amount_paise END) FROM payments AS p WHERE p.sale_id = s.id), 0) AS balance_paise
        FROM sales AS s INNER JOIN customers AS c ON c.id = s.customer_id WHERE s.status = 'active'
          AND (? = 1 OR EXISTS (SELECT 1 FROM user_shops AS access WHERE access.user_id = ? AND access.shop_id = s.shop_id))
          AND (? IS NULL OR s.shop_id = ?)) AS balances
     WHERE balance_paise > 0 GROUP BY customer_id, customer_name, customer_phone
     ORDER BY due_paise DESC, customer_name COLLATE NOCASE LIMIT 100`
  ).bind(...bindings).all<DueRow>();
  res.json({ dues: rows.results });
};

export function reportsRouter(): Router<Env> {
  const router = new Router<Env>();
  router.get("/today", requireAuth, todaySummary);
  router.get("/day", requireAuth, daySummary);
  router.get("/dues", requireAuth, dues);
  return router;
}
