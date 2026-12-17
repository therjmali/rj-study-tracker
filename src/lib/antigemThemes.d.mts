export declare const LIGHT_DEFAULT_ID: string;
export declare const DARK_DEFAULT_ID: string;
export declare const WALLPAPER_IMAGE: string;
export declare const WALLPAPER_ART_PREFIX: string;

export declare const SCENIC_ART_LIST: ReadonlyArray<{
  readonly id: ScenicArtId;
  readonly name: string;
  readonly dark: boolean;
}>;

export type ScenicArtId =
  | 'mountain_mist'
  | 'sunny_sky'
  | 'green_meadow'
  | 'seaside'
  | 'desert_dawn'
  | 'lavender_fields'
  | 'autumn_leaves'
  | 'starry_night'
  | 'nebula'
  | 'moonlit_lake'
  | 'ocean_dusk'
  | 'firefly_forest'
  | 'dune_night'
  | 'neon_skyline'
  | 'deep_sea'
  | 'ember_peaks'
  | 'winter_night'
  | 'twilight_peaks';

export declare const SEED_KEYS: readonly string[];
export declare const ALL_TOKEN_KEYS: ReadonlySet<string>;

export interface AntiGemTheme {
  id: string;
  name: string;
  dark: boolean;
  about: string;
  builtIn: boolean;
  base?: string;
  colors: Record<string, string>;
  wallpaper?: string;
  wallpaperFade?: number;
  hasArt?: boolean;
  recommendedRank?: number;
}

export declare function parseHex(raw: unknown): string | null;
export declare function hexToRgb(hex: string): [number, number, number];
export declare function rgbToHex(rgb: readonly [number, number, number]): string;
export declare function hexToHslTriplet(hex: string): string;
export declare function lerpHex(a: string, b: string, t: number): string;
export declare function luminance(hex: string): number;
export declare function contrastRatio(a: string, b: string): number;
export declare function bestOnHex(bgHex: string): string;
export declare function deriveThemeTokens(map: Record<string, string>, changedKeys: Set<string>, dark: boolean): void;
export declare function checkThemeReadability(colors: Record<string, string>): string[];
export declare const ANTIGEM_BUILT_IN_THEMES: readonly AntiGemTheme[];
export declare function themeHasArt(id: string): boolean;
export declare function getThemeScenicArtId(theme: AntiGemTheme): ScenicArtId | null;
export declare function themeHasWallpaper(theme: AntiGemTheme): boolean;
export declare function getAllThemes(customThemes?: readonly AntiGemTheme[]): AntiGemTheme[];
export declare function findTheme(idOrName: string | null | undefined, customThemes?: readonly AntiGemTheme[]): AntiGemTheme | undefined;
export declare function defaultThemeForSide(dark: boolean): AntiGemTheme;
export declare function resolveThemeColors(theme: AntiGemTheme, customThemes?: readonly AntiGemTheme[], depth?: number): Record<string, string>;

export interface ComputedThemeVars {
  cssVars: Record<string, string>;
  bgHex: string;
  cardHex: string;
  fgHex: string;
  primaryHex: string;
  dark: boolean;
  resolved: Record<string, string>;
}

export declare function computeThemeCssVars(theme: AntiGemTheme, customThemes?: readonly AntiGemTheme[]): ComputedThemeVars;
export declare function exportThemeJson(theme: AntiGemTheme, customThemes?: readonly AntiGemTheme[]): string;
export declare function importThemeJson(raw: string): { theme?: AntiGemTheme; error?: string };
