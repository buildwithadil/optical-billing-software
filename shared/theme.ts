export type ThemeContrast = "#000000" | "#ffffff";
export type ThemeSurface = "light" | "dark";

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

function channelToHex(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
}

function mixHex(first: string, second: string, amount: number): string | null {
  const left = hexToRgb(first);
  const right = hexToRgb(second);
  if (!left || !right) return null;
  const mix = (index: number) => (left[index] * (1 - amount) + right[index] * amount) * 255;
  return `#${channelToHex(mix(0))}${channelToHex(mix(1))}${channelToHex(mix(2))}`;
}

export function accentForSurface(accent: string, surface: ThemeSurface): string | null {
  const background = surface === "light" ? "#ffffff" : "#0a0a0b";
  if (contrastRatio(accent, background) !== null && (contrastRatio(accent, background) ?? 0) >= 4.5) return accent;

  const target = surface === "light" ? "#000000" : "#ffffff";
  for (let step = 1; step <= 8; step += 1) {
    const candidate = mixHex(accent, target, step / 10);
    if (candidate && (contrastRatio(candidate, background) ?? 0) >= 4.5) return candidate;
  }
  return null;
}

export function hasThemeAccentContrast(accent: string): boolean {
  const light = accentForSurface(accent, "light");
  const dark = accentForSurface(accent, "dark");
  if (!light || !dark) return false;
  return bestContrastText(light) !== null && bestContrastText(dark) !== null;
}

export function isDangerHue(accent: string): boolean {
  const rgb = hexToRgb(accent);
  if (!rgb) return false;
  const [red, green, blue] = rgb;
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const chroma = maximum - minimum;
  if (chroma < 0.12) return false;
  let hue = 0;
  if (maximum === red) hue = 60 * (((green - blue) / chroma) % 6);
  else if (maximum === green) hue = 60 * ((blue - red) / chroma + 2);
  else hue = 60 * ((red - green) / chroma + 4);
  if (hue < 0) hue += 360;
  return hue <= 15 || hue >= 345;
}

export function hasAccessibleAccent(accent: string): boolean {
  return bestContrastText(accent) !== null;
}
