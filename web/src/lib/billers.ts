import { billerListResponseSchema, type Biller } from "../../../shared/schemas";

export const BILLER_CACHE_PREFIX = "optical-pos-billers-v1:";

function cacheKey(userId: string, shopId: string): string {
  return `${BILLER_CACHE_PREFIX}${encodeURIComponent(userId)}:${encodeURIComponent(shopId)}`;
}

export function cacheBillers(userId: string, shopId: string, billers: Biller[]): void {
  try {
    window.localStorage.setItem(cacheKey(userId, shopId), JSON.stringify({ billers }));
  } catch {
    // Offline selection still falls back to the authenticated user when storage is unavailable.
  }
}

export function readCachedBillers(userId: string, shopId: string): Biller[] | null {
  try {
    const raw = window.localStorage.getItem(cacheKey(userId, shopId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const payload = billerListResponseSchema.safeParse(parsed);
    return payload.success ? payload.data.billers : null;
  } catch {
    return null;
  }
}
