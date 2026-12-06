/**
 * The merge DECISION for one sync, as a pure function (no storage, no network) so it can be tested hard.
 *
 * Used by the normal sync AND by the "someone pushed first, merge again" retry — they used to be two copies of the
 * same code. Rules, per section:
 *   • only one side changed it            → take that side
 *   • both changed it                     → three-way merge (merge3.ts: per record, additive time, lossless lists)
 *   • one side deleted it, the other edited it afterwards → the EDIT is kept (a deletion never beats real work)
 *   • this device's copy is unreadable    → follow the cloud, never delete the cloud copy
 */
import { deepEqual, mergeThreeWay, type MergeConflict } from './merge3';

export type Sections = Record<string, unknown>;

export interface MergeSectionsInput {
  base: Sections;
  local: Sections;
  remote: Sections;
  /** Sections where the cloud wins a genuine disagreement (this device's values are only start-up defaults). */
  preferRemote?: (key: string) => boolean;
  /** Sections present on this device but not parseable — never treated as "deleted". */
  unreadable?: ReadonlySet<string>;
}

export interface MergeSectionsResult {
  merged: Sections;
  conflicts: Array<{ key: string; conflicts: MergeConflict[] }>;
}

export function mergeSections({ base, local, remote, preferRemote, unreadable }: MergeSectionsInput): MergeSectionsResult {
  const merged: Sections = {};
  const conflicts: MergeSectionsResult['conflicts'] = [];
  const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote), ...(unreadable ?? [])]);
  for (const key of keys) {
    const b = base[key], l = local[key], r = remote[key];
    if (unreadable?.has(key)) { if (r !== undefined) merged[key] = r; continue; }
    if (l === undefined && r === undefined) continue;
    if (l === undefined) {
      if (b === undefined) { merged[key] = r; continue; }          // brand-new on the cloud
      if (deepEqual(b, r)) continue;                               // deleted here, untouched there → deleted
      merged[key] = r;                                             // deleted here but edited there → keep the edit
      conflicts.push({ key, conflicts: [{ path: key, base: b, local: undefined, remote: r, resolution: 'remote' }] });
      continue;
    }
    if (r === undefined) {
      if (b === undefined) { merged[key] = l; continue; }          // brand-new here
      if (deepEqual(b, l)) continue;                               // deleted there, untouched here → deleted
      merged[key] = l;                                             // deleted there but edited here → keep the edit
      conflicts.push({ key, conflicts: [{ path: key, base: b, local: l, remote: undefined, resolution: 'local' }] });
      continue;
    }
    if (b !== undefined && deepEqual(b, l)) { merged[key] = r; continue; }
    if (b !== undefined && deepEqual(b, r)) { merged[key] = l; continue; }
    const res = mergeThreeWay(b, l, r, key, preferRemote?.(key) ? 'remote' : 'local');
    merged[key] = res.value;
    if (res.conflictCount) conflicts.push({ key, conflicts: res.conflicts });
  }
  return { merged, conflicts };
}
