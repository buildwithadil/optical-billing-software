import { defaultTheme, themeSchema, type CatalogOptions, type GeneralSettings, type Theme } from "../../shared/schemas";
import type { Env } from "../types";

export const defaultCatalogOptions: CatalogOptions = {
  lensTypes: ["Single Vision", "Bifocal", "Progressive"],
  indexes: ["1.56", "1.60", "1.67", "1.74"],
  coatings: ["Clear", "Anti-Reflective", "Blue Cut", "Photochromic"]
};

export const defaultGeneralSettings: GeneralSettings = {
  appName: defaultTheme.appName,
  defaultTaxInclusive: true,
  invoiceDefaultFormat: "{PREFIX}/{FY}/{SEQ4}",
  invoiceDefaultPaperSize: "A4"
};

interface SettingRow {
  value: string;
}

export async function readSetting<T>(env: Env, key: string, fallback: T): Promise<T> {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<SettingRow>();
  if (!row) return fallback;

  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function settingUpsertStatement(
  env: Env,
  key: string,
  value: unknown,
  updatedBy: string,
  updatedAt: string
): D1PreparedStatement {
  return env.DB
    .prepare(
      `INSERT INTO settings (key, value, updated_at, updated_by)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by`
    )
    .bind(key, JSON.stringify(value), updatedAt, updatedBy);
}

export async function readTheme(env: Env): Promise<Theme> {
  const stored = await readSetting<unknown>(env, "theme", null);
  const parsed = themeSchema.safeParse(stored);
  return parsed.success ? parsed.data : defaultTheme;
}
