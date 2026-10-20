import type { Env } from "../types";

export type BrandLogoStorage =
  | { kind: "current"; dataColumn: "data_url"; activeColumn: "active"; hasSortOrder: true; hasCreator: false }
  | { kind: "legacy"; dataColumn: "logo_data_url"; activeColumn: "hidden"; hasSortOrder: false; hasCreator: true };

interface TableInfoRow {
  name: string;
}

/**
 * The checked-in migrations define the current layout. A local database created
 * by an older checkout may still contain the legacy layout; detect it without
 * rewriting data so the API can keep serving that database safely.
 */
export async function brandLogoStorage(env: Env): Promise<BrandLogoStorage> {
  const result = await env.DB.prepare("PRAGMA table_info(brand_logos)").all<TableInfoRow>();
  const columns = new Set(result.results.map((row) => row.name));

  if (columns.has("logo_data_url") && columns.has("hidden") && columns.has("created_by")) {
    return { kind: "legacy", dataColumn: "logo_data_url", activeColumn: "hidden", hasSortOrder: false, hasCreator: true };
  }
  if (columns.has("data_url") && columns.has("active") && columns.has("sort_order")) {
    return { kind: "current", dataColumn: "data_url", activeColumn: "active", hasSortOrder: true, hasCreator: false };
  }

  throw new Error(columns.size === 0 ? "brand_logos table is missing" : "Unsupported brand_logos schema");
}
