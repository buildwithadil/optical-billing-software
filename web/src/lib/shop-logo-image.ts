const SHOP_LOGO_FILE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_WIDTH = 300;
const TARGET_BYTES = 40 * 1024;
const MAX_BYTES = 150 * 1024;
const WEBP_QUALITIES = [0.9, 0.8, 0.7];

type Candidate = { dataUrl: string; bytes: number };

function encode(canvas: HTMLCanvasElement, mimeType: "image/png" | "image/webp", quality?: number): Candidate | null {
  try {
    const dataUrl = canvas.toDataURL(mimeType, quality);
    // Browsers without a WebP encoder silently return PNG. Do not treat that as WebP support.
    if (!dataUrl.startsWith(`data:${mimeType};base64,`)) return null;
    const payload = dataUrl.slice(dataUrl.indexOf(",") + 1);
    if (!payload || payload.length % 4 !== 0 || !/^[a-z0-9+/]+={0,2}$/iu.test(payload)) return null;
    const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
    return { dataUrl, bytes: payload.length / 4 * 3 - padding };
  } catch {
    return null;
  }
}

/** Prepare a transparent-capable shop logo; byte limits apply to the decoded base64 payload. */
export async function resizeShopLogo(file: File): Promise<string> {
  if (!SHOP_LOGO_FILE_TYPES.has(file.type)) throw new Error("Choose a PNG, JPEG, or WebP image");

  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    try {
      await image.decode();
    } catch {
      throw new Error("Unable to read this image. Choose a PNG, JPEG, or WebP image");
    }
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("Unable to read this image. Choose another image");

    const scale = Math.min(1, MAX_WIDTH / image.naturalWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your browser cannot resize this image");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    let best = encode(canvas, "image/png");
    // Compare lossless PNG with high-quality WebP first. Lower quality only to reach the target,
    // stopping at 0.7 so small lettering is not needlessly degraded to save a few more bytes.
    for (const quality of WEBP_QUALITIES) {
      const candidate = encode(canvas, "image/webp", quality);
      if (candidate && (!best || candidate.bytes < best.bytes)) best = candidate;
      if (!candidate || (best && best.bytes < TARGET_BYTES)) break;
    }
    if (!best) throw new Error("Your browser cannot prepare this logo. Choose another image");
    if (best.bytes > MAX_BYTES) throw new Error("Logo must be 150 KiB or smaller after resizing. Choose a smaller image");
    return best.dataUrl;
  } finally {
    URL.revokeObjectURL(source);
  }
}
