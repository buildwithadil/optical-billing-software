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

interface ShopReportRow {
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

async function assertShopAccess(env: Env, userId: string, role: string, shopId: string): Promise<void> {
  if (role === "admin") return;
  const row = await env.DB.prepare("SELECT 1 AS assigned FROM user_shops WHERE user_id = ? AND shop_id = ? LIMIT 1").bind(userId, shopId).first<{ assigned: number }>();
  if (!row) throw new BlazeError(403, "Forbidden", { code: "SHOP_ACCESS_DENIED" });
}

function shopAccessBindings(actor: { id: string; role: string }, shopId: string | null): unknown[] {
  return [actor.role === "admin" ? 1 : 0, actor.id, shopId, shopId];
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

  const saleBindings = [range.from, range.to, ...shopAccessBindings(actor, shopId)];
  const paymentBindings = [range.from, range.to, ...shopAccessBindings(actor, shopId)];
  const dueBindings = [range.to, range.to, ...shopAccessBindings(actor, shopId)];

  const [sales, payments, dues] = await Promise.all([
    req.env.DB.prepare(
       `SELECT s.shop_id, sh.name AS shop_name, COUNT(*) AS sale_count, COALESCE(SUM(s.total_paise), 0) AS total_billed_paise
        FROM sales AS s INNER JOIN shops AS sh ON sh.id = s.shop_id
        WHERE s.status = 'active' AND s.created_at >= ? AND s.created_at < ?
          AND (? = 1 OR EXISTS (SELECT 1 FROM user_shops AS access WHERE access.user_id = ? AND access.shop_id = s.shop_id))
          AND (? IS NULL OR s.shop_id = ?)
       GROUP BY s.shop_id, sh.name ORDER BY sh.name COLLATE NOCASE LIMIT 100`
    ).bind(...saleBindings).all<Pick<ShopReportRow, "shop_id" | "shop_name" | "sale_count" | "total_billed_paise">>(),
    req.env.DB.prepare(
       `SELECT s.shop_id,
        COALESCE(SUM(CASE WHEN p.kind <> 'refund' AND p.method = 'cash' THEN p.amount_paise ELSE 0 END), 0) AS cash_received_paise,
        COALESCE(SUM(CASE WHEN p.kind <> 'refund' AND p.method = 'upi' THEN p.amount_paise ELSE 0 END), 0) AS upi_received_paise,
        COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN p.amount_paise ELSE 0 END), 0) AS refunds_paise,
        COALESCE(SUM(CASE WHEN p.kind = 'balance' THEN p.amount_paise ELSE 0 END), 0) AS dues_collected_paise
       FROM payments AS p INNER JOIN sales AS s ON s.id = p.sale_id
        WHERE p.received_at >= ? AND p.received_at < ?
          AND (? = 1 OR EXISTS (SELECT 1 FROM user_shops AS access WHERE access.user_id = ? AND access.shop_id = s.shop_id))
          AND (? IS NULL OR s.shop_id = ?)
       GROUP BY s.shop_id LIMIT 100`
    ).bind(...paymentBindings).all<Pick<ShopReportRow, "shop_id" | "cash_received_paise" | "upi_received_paise" | "refunds_paise" | "dues_collected_paise">>(),
    req.env.DB.prepare(
       `SELECT s.shop_id, COALESCE(SUM(s.total_paise - COALESCE((SELECT SUM(CASE WHEN p.kind = 'refund' THEN -p.amount_paise ELSE p.amount_paise END)
         FROM payments AS p WHERE p.sale_id = s.id AND p.received_at < ?), 0)), 0) AS balance_due_paise
        FROM sales AS s WHERE s.status = 'active' AND s.created_at < ?
          AND (? = 1 OR EXISTS (SELECT 1 FROM user_shops AS access WHERE access.user_id = ? AND access.shop_id = s.shop_id))
          AND (? IS NULL OR s.shop_id = ?)
       GROUP BY s.shop_id LIMIT 100`
     ).bind(...dueBindings).all<Pick<ShopReportRow, "shop_id" | "balance_due_paise">>()
  ]);

  const paymentByShop = new Map(payments.results.map((row) => [row.shop_id, row]));
  const dueByShop = new Map(dues.results.map((row) => [row.shop_id, row]));
  const rows: ShopReportRow[] = sales.results.map((row) => ({
    ...row,
    ...paymentByShop.get(row.shop_id),
    ...dueByShop.get(row.shop_id),
    cash_received_paise: paymentByShop.get(row.shop_id)?.cash_received_paise ?? 0,
    upi_received_paise: paymentByShop.get(row.shop_id)?.upi_received_paise ?? 0,
    refunds_paise: paymentByShop.get(row.shop_id)?.refunds_paise ?? 0,
    dues_collected_paise: paymentByShop.get(row.shop_id)?.dues_collected_paise ?? 0,
    balance_due_paise: dueByShop.get(row.shop_id)?.balance_due_paise ?? 0
  }));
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
  router.get("/day", requireAuth, daySummary);
  router.get("/dues", requireAuth, dues);
  return router;
}
