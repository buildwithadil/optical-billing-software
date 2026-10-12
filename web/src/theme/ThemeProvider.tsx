import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { defaultTheme, themeSchema, type Theme } from "../../../shared/schemas";
import { accentForSurface, bestContrastText } from "../../../shared/theme";
import { apiRequest } from "../lib/api";

interface ThemeContextValue {
  theme: Theme;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue>({ theme: defaultTheme, setTheme: () => undefined });
const CACHE_KEY = "optical-pos-theme";

function hexToRgb(value: string): string | null {
  const hex = value.replace(/^#/u, "");
  const normalized = hex.length === 3 ? hex.split("").map((part) => `${part}${part}`).join("") : hex;
  if (!/^[0-9a-f]{6}$/iu.test(normalized)) return null;

  return [0, 2, 4].map((offset) => Number.parseInt(normalized.slice(offset, offset + 2), 16)).join(" ");
}

function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  const lightAccentHex = accentForSurface(theme.accent, "light") ?? theme.accent;
  const darkAccentHex = accentForSurface(theme.accent, "dark") ?? theme.accent;
  const accent = hexToRgb(lightAccentHex);
  const darkAccent = hexToRgb(darkAccentHex);
  const lightContrast = hexToRgb(bestContrastText(lightAccentHex) ?? theme.accentContrast);
  const darkContrast = hexToRgb(bestContrastText(darkAccentHex) ?? theme.accentContrast);

  if (accent) root.style.setProperty("--accent", accent);
  if (accent) root.style.setProperty("--accent-light", accent);
  if (darkAccent) root.style.setProperty("--accent-dark", darkAccent);
  let themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!themeMeta) {
    themeMeta = document.createElement("meta");
    themeMeta.name = "theme-color";
    document.head.append(themeMeta);
  }
  themeMeta.content = theme.accent;
  if (lightContrast) root.style.setProperty("--accent-contrast-light", lightContrast);
  if (darkContrast) root.style.setProperty("--accent-contrast-dark", darkContrast);
  root.setAttribute("data-theme", theme.defaultMode === "auto" ? "auto" : theme.defaultMode);
  document.title = theme.appName;

}

function cachedTheme(): Theme | null {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const result = themeSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

if (typeof document !== "undefined") {
  const initialTheme = cachedTheme();
  if (initialTheme) applyTheme(initialTheme);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => cachedTheme() ?? defaultTheme);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    let cancelled = false;

    async function loadTheme() {
      try {
        const result = themeSchema.safeParse(await apiRequest<unknown>("/api/settings/theme"));
        if (!cancelled && result.success) {
          setTheme(result.data);
          window.localStorage.setItem(CACHE_KEY, JSON.stringify(result.data));
        }
      } catch {
        // The cached/default theme remains usable when the API is unavailable.
      }
    }

    void loadTheme();

    return () => {
      cancelled = true;
    };
  }, []);

  function updateTheme(nextTheme: Theme): void {
    setTheme(nextTheme);
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(nextTheme));
  }

  return <ThemeContext.Provider value={{ theme, setTheme: updateTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
