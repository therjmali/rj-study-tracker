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

export const PROTECTED_SECTIONS: ReadonlySet<string> = new Set([
  'nursing-tracker-v6',
  'nursing-dbsessions-v1',
]);

export function hasMeaningfulStudyValue(key: string, value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if (key === 'nursing-tracker-v6') {
    const subjects = (value as { subjects?: unknown }).subjects;
    return Array.isArray(subjects) && subjects.length > 0;
  }
  if (key === 'nursing-dbsessions-v1') {
    return Array.isArray(value) && value.length > 0;
  }
  return true;
}

function isEmptyDefaultTracker(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return true;
  const v = value as { subjects?: unknown; dailyLogs?: unknown; folders?: unknown };
  const hasSubjects = Array.isArray(v.subjects) && v.subjects.length > 0;
  const hasLogs = Array.isArray(v.dailyLogs) && v.dailyLogs.length > 0;
  const hasFolders = Array.isArray(v.folders) && v.folders.length > 0;
  return !hasSubjects && !hasLogs && !hasFolders;
}

function isInvalidTrackerShape(value: unknown): boolean {
  return !value || typeof value !== 'object' || Array.isArray(value) || !Array.isArray((value as { subjects?: unknown }).subjects);
}

export interface MergeSectionsInput {
  base: Sections;
  local: Sections;
  remote: Sections;
  /** Sections where the cloud wins a genuine disagreement (this device's values are only start-up defaults). */
  preferRemote?: (key: string) => boolean;
  /** Sections present on this device but not parseable — never treated as "deleted". */
  unreadable?: ReadonlySet<string>;
  /** Core sections that must never be silently deleted wholesale during a merge. */
  protectedKeys?: ReadonlySet<string>;
}

export interface MergeSectionsResult {
  merged: Sections;
  conflicts: Array<{ key: string; conflicts: MergeConflict[] }>;
}

export function mergeSections({
  base,
  local,
  remote,
  preferRemote,
  unreadable,
  protectedKeys = PROTECTED_SECTIONS,
}: MergeSectionsInput): MergeSectionsResult {
  const merged: Sections = {};
  const conflicts: MergeSectionsResult['conflicts'] = [];
  const keys = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote), ...(unreadable ?? [])]);
  for (const key of keys) {
    const b = base[key], l = local[key], r = remote[key];
    if (unreadable?.has(key)) { if (r !== undefined) merged[key] = r; continue; }
    if (l === undefined && r === undefined) continue;
    if (l === undefined) {
      if (b === undefined) { merged[key] = r; continue; }          // brand-new on the cloud
      // Never let a missing core study section on this device delete populated cloud data.
      if (protectedKeys.has(key) && hasMeaningfulStudyValue(key, r)) {
        merged[key] = r;
        conflicts.push({ key, conflicts: [{ path: key, base: b, local: undefined, remote: r, resolution: 'remote' }] });
        continue;
      }
      if (deepEqual(b, r)) continue;                               // deleted here, untouched there → deleted
      merged[key] = r;                                             // deleted here but edited there → keep the edit
      conflicts.push({ key, conflicts: [{ path: key, base: b, local: undefined, remote: r, resolution: 'remote' }] });
      continue;
    }
    if (r === undefined) {
      if (b === undefined) { merged[key] = l; continue; }          // brand-new here
      // Never let a missing core study section in the cloud wipe populated local study data.
      if (protectedKeys.has(key) && hasMeaningfulStudyValue(key, l)) {
        merged[key] = l;
        conflicts.push({ key, conflicts: [{ path: key, base: b, local: l, remote: undefined, resolution: 'local' }] });
        continue;
      }
      if (deepEqual(b, l)) continue;                               // deleted there, untouched here → deleted
      merged[key] = l;                                             // deleted there but edited here → keep the edit
      conflicts.push({ key, conflicts: [{ path: key, base: b, local: l, remote: undefined, resolution: 'local' }] });
      continue;
    }
    // Guard nursing-tracker-v6 against undecoded codec envelopes or blank startup defaults replacing real subjects.
    if (key === 'nursing-tracker-v6') {
      const lValid = !isInvalidTrackerShape(l);
      const rValid = !isInvalidTrackerShape(r);
      if (lValid && !rValid) {
        merged[key] = l;
        conflicts.push({ key, conflicts: [{ path: key, base: b, local: l, remote: r, resolution: 'local' }] });
        continue;
      }
      if (!lValid && rValid) {
        merged[key] = r;
        conflicts.push({ key, conflicts: [{ path: key, base: b, local: l, remote: r, resolution: 'remote' }] });
        continue;
      }
      if (hasMeaningfulStudyValue(key, l) && isEmptyDefaultTracker(r)) {
        merged[key] = l;
        conflicts.push({ key, conflicts: [{ path: key, base: b, local: l, remote: r, resolution: 'local' }] });
        continue;
      }
      if (hasMeaningfulStudyValue(key, r) && isEmptyDefaultTracker(l)) {
        merged[key] = r;
        conflicts.push({ key, conflicts: [{ path: key, base: b, local: l, remote: r, resolution: 'remote' }] });
        continue;
      }
    }
    if (b !== undefined && deepEqual(b, l)) { merged[key] = r; continue; }
    if (b !== undefined && deepEqual(b, r)) { merged[key] = l; continue; }
    const res = mergeThreeWay(b, l, r, key, preferRemote?.(key) ? 'remote' : 'local');
    merged[key] = res.value;
    if (res.conflictCount) conflicts.push({ key, conflicts: res.conflicts });
  }
  return { merged, conflicts };
}
