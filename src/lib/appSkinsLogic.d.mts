export type AppSkinId = 'classic' | 'aurora' | 'royal' | 'emerald' | 'sunset' | 'ocean' | 'mono';

export interface SkinTone {
  primary: string;
  fg: string;
  card: string;
  glowA: string;
  glowB: string;
}

export interface AppSkinDef {
  id: AppSkinId;
  name: string;
  emoji: string;
  desc: string;
  serif?: boolean;
  light?: SkinTone;
  dark?: SkinTone;
}

export const APP_SKIN_DEFS: readonly AppSkinDef[];
export const VIBRANT_SKINS: readonly AppSkinId[];
export const DEFAULT_SKIN: AppSkinId;
export function isSkinId(v: unknown): v is AppSkinId;
export function skinDef(id: unknown): AppSkinDef;
export function normalizeSkin(v: unknown): AppSkinId;
export function skinVars(id: AppSkinId): Record<string, string>;
export function pickNextVibrantSkin(current: AppSkinId, randomFn?: () => number): AppSkinId;
