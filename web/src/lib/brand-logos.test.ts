import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { BrandLogo } from "../../../shared/schemas";
import { cacheBrandLogos, clearCachedBrandLogos, loadBrandLogos, readCachedBrandLogos, resizeBrandLogo } from "./brand-logos";

const userId = "00000000-0000-4000-8000-000000000001";
const oldLogo: BrandLogo = {
  id: userId,
  name: "Old logo",
  data_url: "data:image/png;base64,AAAA",
  sort_order: 0,
  active: true,
  created_at: "2026-01-01T00:00:00.000Z"
};
const freshLogo: BrandLogo = { ...oldLogo, name: "Fresh logo" };

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  const storage = {
    get length() { return values.size; },
    key(index: number) { return [...values.keys()][index] ?? null; },
    getItem(key: string) { return values.get(key) ?? null; },
    setItem(key: string, value: string) {
      values.set(key, value);
      Object.defineProperty(storage, key, { configurable: true, enumerable: true, value });
    },
    removeItem(key: string) {
      values.delete(key);
      delete (storage as Record<string, unknown>)[key];
    },
    clear() { for (const key of values.keys()) delete (storage as Record<string, unknown>)[key]; values.clear(); }
  } as Storage & Record<string, unknown>;
  return storage;
}

describe("brand logo offline cache", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { localStorage: memoryStorage() });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("stores logo lists per user and clears them as private cache data", () => {
    cacheBrandLogos(userId, [oldLogo]);
    cacheBrandLogos("00000000-0000-4000-8000-000000000002", [freshLogo]);

    expect(readCachedBrandLogos(userId)).toEqual([oldLogo]);
    clearCachedBrandLogos();
    expect(readCachedBrandLogos(userId)).toBeNull();
    expect(readCachedBrandLogos("00000000-0000-4000-8000-000000000002")).toBeNull();
  });

  test("renders stale data first and revalidates it from the API", async () => {
    cacheBrandLogos(userId, [oldLogo]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ brand_logos: [freshLogo] }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    })));
    const updates: BrandLogo[][] = [];

    await loadBrandLogos(userId, (logos) => updates.push(logos));

    expect(updates).toEqual([[oldLogo], [freshLogo]]);
    expect(readCachedBrandLogos(userId)).toEqual([freshLogo]);
  });

  test("rejects unsupported picker formats before reading the file", async () => {
    await expect(resizeBrandLogo({ type: "image/gif" } as File)).rejects.toThrow("Choose a PNG, JPEG, or WebP image");
  });
});
