import { afterEach, describe, expect, test, vi } from "vitest";
import { resizeShopLogo } from "./shop-logo-image";

function dataUrl(mimeType: string, bytes: number): string {
  return `data:${mimeType};base64,${btoa("a".repeat(bytes))}`;
}

function browser({ width = 1200, height = 600, encode = (mimeType: string) => dataUrl(mimeType, 1024) } = {}) {
  const decode = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("Image", class {
    naturalWidth = width;
    naturalHeight = height;
    src = "";
    decode = decode;
  });
  const revokeObjectURL = vi.fn();
  const createObjectURL = vi.fn().mockReturnValue("blob:shop-logo");
  vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
  const drawImage = vi.fn();
  const canvas = {
    width: 0, height: 0,
    getContext: vi.fn().mockReturnValue({ drawImage }),
    toDataURL: vi.fn(encode)
  };
  vi.stubGlobal("document", { createElement: vi.fn().mockReturnValue(canvas) });
  return { canvas, decode, drawImage, createObjectURL, revokeObjectURL };
}

const file = { type: "image/png" } as File;

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("shop logo image preparation", () => {
  test.each([
    [1200, 600, 300, 150],
    [600, 1200, 300, 600],
    [120, 80, 120, 80],
    [100, 500, 100, 500]
  ])("fits %i × %i to %i × %i without upscaling or imposing a height cap", async (width, height, expectedWidth, expectedHeight) => {
    const { canvas, drawImage, revokeObjectURL } = browser({ width, height });
    await resizeShopLogo(file);
    expect([canvas.width, canvas.height]).toEqual([expectedWidth, expectedHeight]);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, expectedWidth, expectedHeight);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:shop-logo");
  });

  test.each(["image/png", "image/jpeg", "image/webp"])("accepts %s inputs and chooses the smaller high-quality transparent-capable format", async (mimeType) => {
    const png = dataUrl("image/png", 8000);
    const webp = dataUrl("image/webp", 3000);
    const { canvas } = browser({ encode: (type) => type === "image/png" ? png : webp });
    expect(await resizeShopLogo({ type: mimeType } as File)).toBe(webp);
    expect(canvas.toDataURL.mock.calls.map((call) => call[0])).toEqual(["image/png", "image/webp"]);
  });

  test("keeps PNG when it is smaller, without degrading an already small logo", async () => {
    const png = dataUrl("image/png", 2000);
    const { canvas } = browser({ encode: (type) => type === "image/png" ? png : dataUrl("image/webp", 8000) });
    expect(await resizeShopLogo(file)).toBe(png);
    expect(canvas.toDataURL).toHaveBeenCalledTimes(2);
  });

  test("tries lower WebP quality only until it reaches the 40 KiB target", async () => {
    const { canvas } = browser();
    canvas.toDataURL.mockImplementation((type, quality?: number) => dataUrl(type, type === "image/png" ? 100000 : quality === 0.9 ? 70000 : 30000));
    expect(await resizeShopLogo(file)).toBe(dataUrl("image/webp", 30000));
    expect(canvas.toDataURL).toHaveBeenCalledTimes(3);
    expect(canvas.toDataURL).toHaveBeenLastCalledWith("image/webp", 0.8);
  });

  test.each(["fallback", "throw"])("uses PNG when WebP encoding is unsupported (%s)", async (mode) => {
    const png = dataUrl("image/png", 50000);
    browser({ encode: (type) => {
      if (type === "image/png") return png;
      if (mode === "throw") throw new Error("Unsupported format");
      return dataUrl("image/png", 1);
    } });
    expect(await resizeShopLogo(file)).toBe(png);
  });

  test("accepts the smallest sensible result above the target when further compression is not worthwhile", async () => {
    const { canvas } = browser();
    canvas.toDataURL.mockImplementation((type, quality?: number) => dataUrl(type, type === "image/png" ? 60000 : quality === 0.9 ? 100000 : 70000));
    expect(await resizeShopLogo(file)).toBe(dataUrl("image/png", 60000));
    expect(canvas.toDataURL).toHaveBeenLastCalledWith("image/webp", 0.7);
  });

  test.each([150 * 1024 - 1, 150 * 1024])("accepts %i decoded bytes even when the data URL exceeds 150 KiB", async (bytes) => {
    browser({ encode: (type) => dataUrl(type, bytes) });
    const result = await resizeShopLogo(file);
    expect(result.length).toBeGreaterThan(150 * 1024);
    expect(atob(result.split(",")[1])).toHaveLength(bytes);
  });

  test("rejects every candidate above 150 KiB decoded bytes and releases the file URL", async () => {
    const { revokeObjectURL } = browser({ encode: (type) => dataUrl(type, 150 * 1024 + 1) });
    await expect(resizeShopLogo(file)).rejects.toThrow("Logo must be 150 KiB or smaller after resizing");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:shop-logo");
  });

  test.each(["image/gif", "image/svg+xml", "application/pdf", ""])("rejects %s before decoding", async (type) => {
    const { createObjectURL } = browser();
    await expect(resizeShopLogo({ type } as File)).rejects.toThrow("Choose a PNG, JPEG, or WebP image");
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  test("normalizes decode failures to an actionable error and releases the file URL", async () => {
    const { decode, revokeObjectURL } = browser();
    decode.mockRejectedValue(new Error("EncodingError"));
    await expect(resizeShopLogo(file)).rejects.toThrow("Unable to read this image. Choose a PNG, JPEG, or WebP image");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:shop-logo");
  });

  test("rejects images with no readable dimensions", async () => {
    const { canvas } = browser({ width: 0 });
    await expect(resizeShopLogo(file)).rejects.toThrow("Unable to read this image");
    expect(canvas.toDataURL).not.toHaveBeenCalled();
  });

  test("reports an unavailable canvas instead of accepting the file", async () => {
    const { canvas, revokeObjectURL } = browser();
    canvas.getContext.mockReturnValue(null);
    await expect(resizeShopLogo(file)).rejects.toThrow("Your browser cannot resize this image");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:shop-logo");
  });

  test("rejects failed canvas serialization instead of returning an invalid image", async () => {
    browser({ encode: () => "data:," });
    await expect(resizeShopLogo(file)).rejects.toThrow("Your browser cannot prepare this logo");
  });
});
