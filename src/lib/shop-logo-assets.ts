import type { Env } from "../types";
import { sha256Hex } from "./crypto";

/** Append only. A concurrent upload of identical bytes reuses the unique hash. */
export async function saveShopLogoAsset(env: Env, dataUrl: string | null | undefined): Promise<string | null> {
  if (!dataUrl) return null;
  const sha256 = await sha256Hex(dataUrl);
  const existing = await env.DB.prepare(
    "SELECT id FROM shop_logo_assets WHERE sha256 = ? OR (sha256 IS NULL AND data_url = ?) LIMIT 1"
  ).bind(sha256, dataUrl).first<{ id: string }>();
  if (existing) return existing.id;
  const id = crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO shop_logo_assets (id, sha256, data_url, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(sha256) DO NOTHING"
  ).bind(id, sha256, dataUrl, new Date().toISOString()).run();
  const stored = await env.DB.prepare("SELECT id FROM shop_logo_assets WHERE sha256 = ?")
    .bind(sha256).first<{ id: string }>();
  if (!stored) throw new Error("Shop logo asset could not be stored");
  return stored.id;
}

/** Resolve only the sale's immutable reference, never the live shop's logo. */
export async function resolveShopLogo(env: Env, snapshot: Record<string, unknown>): Promise<string | null> {
  if (typeof snapshot.logo_asset_id === "string" && snapshot.logo_asset_id) {
    const asset = await env.DB.prepare("SELECT data_url FROM shop_logo_assets WHERE id = ?")
      .bind(snapshot.logo_asset_id).first<{ data_url: string }>();
    return asset?.data_url ?? null;
  }
  return typeof snapshot.logo_data_url === "string" && snapshot.logo_data_url ? snapshot.logo_data_url : null;
}
