import { describe, expect, test, vi } from "vitest";
import { resolveShopLogo, saveShopLogoAsset } from "./shop-logo-assets";
import type { Env } from "../types";

function database(results: unknown[]) {
  const first = vi.fn();
  for (const result of results) first.mockResolvedValueOnce(result);
  const run = vi.fn().mockResolvedValue({ meta: { changes: 1 } });
  const prepare = vi.fn(() => ({ bind: vi.fn().mockReturnValue({ first, run }) }));
  return { env: { DB: { prepare } } as unknown as Env, prepare, first, run };
}

describe("immutable shop logo assets", () => {
  test("reuses an existing hash or migration asset without writes", async () => {
    const db = database([{ id: "asset-one" }]);
    expect(await saveShopLogoAsset(db.env, "data:image/png;base64,AAAA")).toBe("asset-one");
    expect(db.run).not.toHaveBeenCalled();
  });
  test("stores a new hash and reads the winner of a concurrent insert", async () => {
    const db = database([null, { id: "winning-asset" }]);
    expect(await saveShopLogoAsset(db.env, "data:image/png;base64,AAAA")).toBe("winning-asset");
    expect(db.run).toHaveBeenCalledTimes(1);
    expect(db.prepare).toHaveBeenCalledWith(expect.stringContaining("ON CONFLICT(sha256) DO NOTHING"));
  });
  test("resolves the sale reference, not the current shop", async () => {
    const db = database([{ data_url: "saved-image" }]);
    expect(await resolveShopLogo(db.env, { logo_asset_id: "saved-id" })).toBe("saved-image");
    expect(db.prepare).toHaveBeenCalledWith("SELECT data_url FROM shop_logo_assets WHERE id = ?");
  });
  test("legacy embedded logos remain readable without a database lookup", async () => {
    const db = database([]);
    expect(await resolveShopLogo(db.env, { logo_data_url: "legacy-image" })).toBe("legacy-image");
    expect(await resolveShopLogo(db.env, {})).toBeNull();
    expect(db.prepare).not.toHaveBeenCalled();
  });
});
