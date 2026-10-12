import { BlazeError } from "blazefw";
import type { Handler } from "blazefw";
import type { Env } from "../types";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export const csrfGuard: Handler<Env> = (req, _res, next) => {
  if (!MUTATING_METHODS.has(req.method)) {
    next();
    return;
  }

  const contentType = req.header("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
  const requestedWith = req.header("X-Requested-With");

  if (contentType !== "application/json" || !requestedWith) {
    throw new BlazeError(403, "Request rejected", { code: "CSRF_CHECK_FAILED" });
  }

  next();
};
