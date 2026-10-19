import { BlazeError, createApp } from "blazefw";
import type { ErrorHandler, Handler } from "blazefw";
import { requestId } from "blazefw/middleware/request-id";
import { secureHdrs } from "blazefw/middleware/secure-headers";
import { csrfGuard } from "./middleware/csrf";
import { d1MetaMiddleware } from "./middleware/d1-meta";
import { authRouter } from "./routes/auth";
import { auditRouter } from "./routes/audit";
import { categoriesRouter } from "./routes/categories";
import { lensNamesRouter } from "./routes/lens-names";
import { customersRouter } from "./routes/customers";
import { shopsRouter } from "./routes/shops";
import { settingsRouter } from "./routes/settings";
import { salesRouter } from "./routes/sales";
import { reportsRouter } from "./routes/reports";
import { exportRouter } from "./routes/export";
import { usersRouter } from "./routes/users";
import { brandLogosRouter } from "./routes/brand-logos";
import type { Env } from "./types";

const app = createApp<Env>();

// Blaze 1.0.2's built-in middleware declarations use BlazeRequest<never>,
// although the middleware does not read bindings at runtime.
const requestIdMiddleware = requestId() as unknown as Handler<Env>;
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'"
].join("; ");
const secureHeadersMiddleware = secureHdrs({ contentSecurityPolicy }) as unknown as Handler<Env>;

app.use(d1MetaMiddleware);
app.use(requestIdMiddleware);
app.use(secureHeadersMiddleware);
app.use("/api", csrfGuard);

const errorHandler: ErrorHandler<Env> = (error, req, res, _next) => {
  // Blaze does not run response hooks for errors thrown after dispatch, so
  // preserve the same request-id and security headers on error responses.
  res
    .header("X-Request-Id", req.id || crypto.randomUUID())
    .header("Content-Security-Policy", contentSecurityPolicy)
    .header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    .header("X-Frame-Options", "DENY")
    .header("X-Content-Type-Options", "nosniff")
    .header("Referrer-Policy", "strict-origin-when-cross-origin")
    .header("X-XSS-Protection", "0")
    .header("Permissions-Policy", "geolocation=(), camera=(), microphone=()");

  if (error instanceof BlazeError) {
    const code =
      typeof error.meta.code === "string"
        ? error.meta.code
        : error.status >= 500
          ? "INTERNAL_ERROR"
          : "HTTP_ERROR";

    const body: { error: string; code: string; fields?: Record<string, string> } = {
      error: error.message,
      code
    };
    if (typeof error.meta.fields === "object" && error.meta.fields !== null) {
      body.fields = error.meta.fields as Record<string, string>;
    }
    res.status(error.status).json(body);
    return;
  }

  res.status(500).json({
    error: "Internal Server Error",
    code: "INTERNAL_ERROR"
  });
};

app.notFound((_req, res) => {
  res.status(404).json({
    error: "Not Found",
    code: "NOT_FOUND"
  });
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.use("/api/auth", authRouter());
app.use("/api/audit", auditRouter());
app.use("/api/settings", settingsRouter());
app.use("/api/shops", shopsRouter());
app.use("/api/users", usersRouter());
app.use("/api/brand-logos", brandLogosRouter());
app.use("/api/categories", categoriesRouter());
app.use("/api/lens-names", lensNamesRouter());
app.use("/api/customers", customersRouter());
app.use("/api/sales", salesRouter());
app.use("/api/reports", reportsRouter());
app.use("/api/export", exportRouter());
app.onError(errorHandler);

export default {
  fetch: app.fetch
};
