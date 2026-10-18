import { z } from "zod";
import { brandLogoDataUrlSchema, brandLogoListResponseSchema, MAX_BRAND_LOGO_DATA_URL_LENGTH, type BrandLogo } from "../../../shared/schemas";
import { apiRequest } from "./api";

export const BRAND_LOGO_CACHE_PREFIX = "optical-pos-brand-logos:";

const brandLogoCacheSchema = brandLogoListResponseSchema.extend({ cached_at: z.number().int().nonnegative() });

function cacheKey(userId: string): string {
  return `${BRAND_LOGO_CACHE_PREFIX}${encodeURIComponent(userId)}`;
}

export function readCachedBrandLogos(userId: string): BrandLogo[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(cacheKey(userId));
    if (!raw) return null;
    const result = brandLogoCacheSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data.brand_logos : null;
  } catch {
    return null;
  }
}

export function cacheBrandLogos(userId: string, brandLogos: BrandLogo[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(cacheKey(userId), JSON.stringify({ brand_logos: brandLogos, cached_at: Date.now() }));
  } catch {
    // Offline rendering still works for the current session when storage is unavailable.
  }
}

export function clearCachedBrandLogos(): void {
  if (typeof window === "undefined") return;
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(BRAND_LOGO_CACHE_PREFIX)) window.localStorage.removeItem(key);
    }
  } catch {
    // Best effort cache cleanup.
  }
}

/** Return the stale list immediately, then replace it with the server list when available. */
export async function loadBrandLogos(userId: string, onUpdate: (brandLogos: BrandLogo[]) => void): Promise<void> {
  const cached = readCachedBrandLogos(userId);
  if (cached) onUpdate(cached);

  try {
    const payload = brandLogoListResponseSchema.parse(await apiRequest<unknown>("/api/brand-logos"));
    cacheBrandLogos(userId, payload.brand_logos);
    onUpdate(payload.brand_logos);
  } catch (caught) {
    if (!cached) throw caught;
  }
}

const BRAND_LOGO_FILE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const OUTPUT_TYPES: Record<string, string[]> = {
  "image/png": ["image/png", "image/webp", "image/jpeg"],
  "image/jpeg": ["image/jpeg", "image/webp", "image/png"],
  "image/webp": ["image/webp", "image/jpeg", "image/png"]
};
const QUALITY_STEPS = [0.9, 0.75, 0.6, 0.45, 0.3, 0.18];
const SCALE_STEPS = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1];

/** Resize a picker image to the invoice tile bounds and a 40 KB data URL. */
export async function resizeBrandLogo(file: File): Promise<string> {
  if (!BRAND_LOGO_FILE_TYPES.has(file.type)) throw new Error("Choose a PNG, JPEG, or WebP image");

  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("Unable to read this image");

    const fitScale = Math.min(1, 300 / image.naturalWidth, 100 / image.naturalHeight);
    for (const scaleFactor of SCALE_STEPS) {
      const scale = fitScale * scaleFactor;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Your browser cannot resize this image");
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      for (const mimeType of OUTPUT_TYPES[file.type]) {
        const qualities = mimeType === "image/png" ? [undefined] : QUALITY_STEPS;
        for (const quality of qualities) {
          const dataUrl = quality === undefined ? canvas.toDataURL(mimeType) : canvas.toDataURL(mimeType, quality);
          if (dataUrl.length > MAX_BRAND_LOGO_DATA_URL_LENGTH) continue;
          const parsed = brandLogoDataUrlSchema.safeParse(dataUrl);
          if (parsed.success) return parsed.data;
        }
      }
    }
    throw new Error("Please choose a smaller logo image");
  } finally {
    URL.revokeObjectURL(source);
  }
}
