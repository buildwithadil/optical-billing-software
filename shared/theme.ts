export type ThemeContrast = "#000000" | "#ffffff";

function hexChannel(value: string): number {
  return Number.parseInt(value, 16) / 255;
}

export function hexToRgb(hex: string): [number, number, number] | null {
  if (!/^#[0-9a-f]{6}$/iu.test(hex)) return null;
  return [hexChannel(hex.slice(1, 3)), hexChannel(hex.slice(3, 5)), hexChannel(hex.slice(5, 7))];
}

export function relativeLuminance(hex: string): number | null {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;

  const linear = rgb.map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

export function contrastRatio(first: string, second: string): number | null {
  const firstLuminance = relativeLuminance(first);
  const secondLuminance = relativeLuminance(second);
  if (firstLuminance === null || secondLuminance === null) return null;

  const lighter = Math.max(firstLuminance, secondLuminance);
  const darker = Math.min(firstLuminance, secondLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

export function bestContrastText(accent: string): ThemeContrast | null {
  const whiteRatio = contrastRatio(accent, "#ffffff");
  const blackRatio = contrastRatio(accent, "#000000");
  if (whiteRatio === null || blackRatio === null) return null;

  if (whiteRatio >= 4.5 && whiteRatio >= blackRatio) return "#ffffff";
  if (blackRatio >= 4.5) return "#000000";
  return null;
}

export function hasAccessibleAccent(accent: string): boolean {
  return bestContrastText(accent) !== null;
}
