import type { ThemeName } from "./schema";

/** One color theme: CSS variables the renderer injects into the page. */
export interface Theme {
  name: ThemeName;
  label: string;
  primary: string;
  accent: string;
  bg: string;
  ink: string;
  muted: string;
  card: string;
}

/** Six themes the caller can pick by voice ("make it blue", "use the sunset one"). */
export const THEMES: Record<ThemeName, Theme> = {
  ocean: {
    name: "ocean",
    label: "Ocean blue",
    primary: "#0e7490",
    accent: "#06b6d4",
    bg: "#f0f9ff",
    ink: "#0f172a",
    muted: "#475569",
    card: "#ffffff",
  },
  sunset: {
    name: "sunset",
    label: "Warm sunset",
    primary: "#c2410c",
    accent: "#f59e0b",
    bg: "#fff7ed",
    ink: "#1c1917",
    muted: "#57534e",
    card: "#ffffff",
  },
  forest: {
    name: "forest",
    label: "Green forest",
    primary: "#166534",
    accent: "#65a30d",
    bg: "#f0fdf4",
    ink: "#052e16",
    muted: "#3f6212",
    card: "#ffffff",
  },
  lavender: {
    name: "lavender",
    label: "Purple lavender",
    primary: "#6d28d9",
    accent: "#a78bfa",
    bg: "#f5f3ff",
    ink: "#1e1b4b",
    muted: "#5b21b6",
    card: "#ffffff",
  },
  ember: {
    name: "ember",
    label: "Red ember",
    primary: "#b91c1c",
    accent: "#f97316",
    bg: "#fef2f2",
    ink: "#1c1917",
    muted: "#78716c",
    card: "#ffffff",
  },
  slate: {
    name: "slate",
    label: "Grey slate",
    primary: "#334155",
    accent: "#64748b",
    bg: "#f8fafc",
    ink: "#0f172a",
    muted: "#475569",
    card: "#ffffff",
  },
};

export function themeOf(name: ThemeName): Theme {
  return THEMES[name] || THEMES.ocean;
}
