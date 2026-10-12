import { BlazeError, Router } from "blazefw";
import type { Handler } from "blazefw";
import { defaultTheme, generalSettingsSchema, catalogOptionsSchema, themeUpdateSchema } from "../../shared/schemas";
import { accentForSurface, bestContrastText } from "../../shared/theme";
import { requireAuth, requireRole } from "../middleware/auth";
import { auditStatement } from "../lib/audit";
import { parseJson } from "../lib/http";
import {
  defaultCatalogOptions,
  defaultGeneralSettings,
  readSetting,
  readTheme,
  settingUpsertStatement
} from "../lib/settings";
import { getAuthenticatedUser } from "../lib/session";
import type { Env } from "../types";

const getTheme: Handler<Env> = async (req, res) => {
  const stored = await readTheme(req.env);
  const contrast = bestContrastText(stored.accent);
  res.json({
    ...defaultTheme,
    ...stored,
    accentContrast: contrast ?? defaultTheme.accentContrast
  });
};

const putTheme: Handler<Env> = async (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });

  const input = await parseJson(req, themeUpdateSchema);
  const lightAccent = accentForSurface(input.accent, "light");
  const accentContrast = lightAccent ? bestContrastText(lightAccent) : null;
  if (!accentContrast) {
    throw new BlazeError(422, "Choose an accent with readable contrast", {
      code: "THEME_CONTRAST_FAILED",
      fields: { accent: "The accent must meet WCAG AA contrast with black or white text" }
    });
  }

  const value = { ...input, accentContrast };
  const at = new Date().toISOString();
  await req.env.DB.batch([
    settingUpsertStatement(req.env, "theme", value, user.id, at),
    auditStatement(req.env, {
      userId: user.id,
      action: "settings.theme.update",
      entity: "settings",
      entityId: "theme",
      metadata: { appName: value.appName, accent: value.accent, radius: value.radius, font: value.font, defaultMode: value.defaultMode },
      at
    })
  ]);

  res.json(value);
};

const getGeneral: Handler<Env> = async (req, res) => {
  res.json(await readSetting(req.env, "general", defaultGeneralSettings));
};

const putGeneral: Handler<Env> = async (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });

  const value = await parseJson(req, generalSettingsSchema);
  const at = new Date().toISOString();
  await req.env.DB.batch([
    settingUpsertStatement(req.env, "general", value, user.id, at),
    auditStatement(req.env, {
      userId: user.id,
      action: "settings.general.update",
      entity: "settings",
      entityId: "general",
      metadata: value,
      at
    })
  ]);

  res.json(value);
};

const getCatalogOptions: Handler<Env> = async (req, res) => {
  res.json(await readSetting(req.env, "catalog_options", defaultCatalogOptions));
};

const putCatalogOptions: Handler<Env> = async (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) throw new BlazeError(401, "Unauthorized", { code: "UNAUTHORIZED" });

  const value = await parseJson(req, catalogOptionsSchema);
  const at = new Date().toISOString();
  await req.env.DB.batch([
    settingUpsertStatement(req.env, "catalog_options", value, user.id, at),
    auditStatement(req.env, {
      userId: user.id,
      action: "settings.catalog_options.update",
      entity: "settings",
      entityId: "catalog_options",
      metadata: { lensTypes: value.lensTypes.length, indexes: value.indexes.length, coatings: value.coatings.length },
      at
    })
  ]);

  res.json(value);
};

export function settingsRouter(): Router<Env> {
  const router = new Router<Env>();

  router.get("/theme", getTheme);
  router.put("/theme", requireAuth, requireRole("admin"), putTheme);
  router.get("/general", requireAuth, requireRole("admin"), getGeneral);
  router.put("/general", requireAuth, requireRole("admin"), putGeneral);
  router.get("/catalog_options", requireAuth, requireRole("admin"), getCatalogOptions);
  router.put("/catalog_options", requireAuth, requireRole("admin"), putCatalogOptions);

  return router;
}
