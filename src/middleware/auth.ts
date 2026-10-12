import { BlazeError } from "blazefw";
import type { BlazeRequest, Handler } from "blazefw";
import type { Env } from "../types";
import { getAuthenticatedUser, loadRequestSession, setAuthenticatedUser } from "../lib/session";
import type { Role } from "../lib/session";

export const requireAuth: Handler<Env> = async (req, res, next) => {
  const session = await loadRequestSession(req, res);
  if (!session) {
    throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
  }

  setAuthenticatedUser(req, session.user);
  next();
};

export function requireRole(role: Role): Handler<Env> {
  return (req, _res, next) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
    }

    if (user.role !== role) {
      throw new BlazeError(403, "Forbidden", { code: "INSUFFICIENT_PERMISSIONS" });
    }

    next();
  };
}

export type ShopIdSource =
  | string
  | ((req: BlazeRequest<Env>) => string | null | Promise<string | null>);

export function requireShop(shopIdFrom: ShopIdSource): Handler<Env> {
  return async (req, _res, next) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });
    }

    if (user.role === "admin") {
      next();
      return;
    }

    const shopId = typeof shopIdFrom === "string" ? shopIdFrom : await shopIdFrom(req);
    if (!shopId) {
      throw new BlazeError(400, "Shop is required", { code: "SHOP_REQUIRED" });
    }

    const assignment = await req.env.DB
      .prepare("SELECT 1 AS assigned FROM user_shops WHERE user_id = ? AND shop_id = ? LIMIT 1")
      .bind(user.id, shopId)
      .first<{ assigned: number }>();

    if (!assignment) {
      throw new BlazeError(403, "Forbidden", { code: "SHOP_ACCESS_DENIED" });
    }

    next();
  };
}
