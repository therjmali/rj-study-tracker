/**
 * Generic three-way merge for JSON documents.
 *
 * Used by the sync engine on the app's localStorage sections: the *base* is the
 * last value that both this device and the cloud agreed on, *local* is what this
 * device has now and *remote* is what the server holds. That lets two phones add
 * different topics in the same hour and both keep their work — a plain
 * last-write-wins upload would silently delete one of them.
 *
 * Rules
 * -----
 *  • Only one side changed a value → take that side.
 *  • Both changed it to the same thing → fine.
 *  • Both changed differently → objects merge per key, arrays of objects with a
 *    stable id (`id`, else `date`, else `key`) merge per element, everything
 *    else resolves to the local value **and is recorded as a conflict** so the
 *    UI can show exactly what happened and offer the cloud copy.
 *  • Deletions are respected: an element present in the base but missing on one
 *    side is treated as deleted when the other side did not touch it.
 */

export interface MergeConflict {
  path: string;
  base: unknown;
  local: unknown;
  remote: unknown;
  resolution: 'local' | 'remote';
}

export interface MergeResult<T = unknown> {
  value: T;
  conflicts: MergeConflict[];
  /** Number of leaf values that both sides changed differently. */
  conflictCount: number;
}

const MAX_DEPTH = 40;

/** Totals that grow on every device: merged additively (base + what this device added + what the other added). */
const COUNTER_KEYS = new Set(['timeSpent', 'hoursStudied']);
/** "Last changed" stamps: the newer one is simply right — never a conflict. */
const STAMP_KEYS = new Set(['lastUpdated', 'updatedAt']);

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify((value as Record<string, unknown>)[k])}`).join(',')}}`;
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  return jsonEqual(a, b);
}

const isPlainOrArray = (v: object): boolean => {
  if (Array.isArray(v)) return true;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/**
 * Structural equality with EXACTLY the semantics of comparing `stableStringify` output (key order ignored, undefined
 * ≡ null, non-finite numbers ≡ null) — but it allocates nothing and stops at the first difference. Comparing two
 * 3 MB documents by building two 3 MB strings made every background sync stall the screen on a phone.
 */
function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  const x = a === undefined ? null : a;
  const y = b === undefined ? null : b;
  if (x === y) return true;
  const tx = typeof x;
  if (tx === 'number' && typeof y === 'number') return !Number.isFinite(x as number) && !Number.isFinite(y);   // NaN/±Infinity serialise to null (equal to each other, not to numbers)
  if (tx !== 'object' || typeof y !== 'object' || x === null || y === null) {
    // null vs a non-finite number both serialise to "null"
    if (x === null && typeof y === 'number') return !Number.isFinite(y);
    if (y === null && tx === 'number') return !Number.isFinite(x as number);
    return stableStringify(x) === stableStringify(y);
  }
  const ox = x as object, oy = y as object;
  if (!isPlainOrArray(ox) || !isPlainOrArray(oy)) return stableStringify(x) === stableStringify(y);   // Date, Map, … keep the exact old behaviour
  const ax = Array.isArray(ox), ay = Array.isArray(oy);
  if (ax !== ay) return false;
  if (ax) {
    const lx = ox as unknown[], ly = oy as unknown[];
    if (lx.length !== ly.length) return false;
    for (let i = 0; i < lx.length; i++) if (!jsonEqual(lx[i], ly[i])) return false;
    return true;
  }
  const rx = ox as Record<string, unknown>, ry = oy as Record<string, unknown>;
  const kx = Object.keys(rx);
  if (kx.length !== Object.keys(ry).length) return false;
  for (const k of kx) {
    if (!Object.prototype.hasOwnProperty.call(ry, k)) return false;
    if (!jsonEqual(rx[k], ry[k])) return false;
  }
  return true;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** The stable identity of a list item: id → date → key. */
function identityOf(item: unknown): string | null {
  if (!isPlainObject(item)) return null;
  for (const field of ['id', 'date', 'key', 'topicId', 'subjectId']) {
    const value = item[field];
    if (typeof value === 'string' && value) return `${field}:${value}`;
    if (typeof value === 'number' && Number.isFinite(value)) return `${field}:${value}`;
  }
  return null;
}

/**
 * Lists of plain objects that have no stable identity (study-time entries, …) are merged as a MULTISET of values:
 * what either device added is kept (including two identical entries), what either device removed — and the other
 * did not touch — is removed. Nothing is ever dropped just because both devices edited the same list.
 */
function mergeAsMultiset(base: unknown, local: unknown[], remote: unknown[]): unknown[] {
  const count = (list: unknown[]) => { const m = new Map<string, number>(); for (const x of list) { const k = stableStringify(x); m.set(k, (m.get(k) || 0) + 1); } return m; };
  const hasBase = Array.isArray(base);
  const cb = count(hasBase ? (base as unknown[]) : []), cl = count(local), cr = count(remote);
  const want = new Map<string, number>();
  for (const k of new Set([...cl.keys(), ...cr.keys()])) {
    const l = cl.get(k) || 0, r = cr.get(k) || 0, b = cb.get(k) || 0;
    want.set(k, hasBase ? Math.max(0, l + r - b) : Math.max(l, r));
  }
  const out: unknown[] = [];
  for (const list of [local, remote]) {
    for (const x of list) {
      const k = stableStringify(x);
      const left = want.get(k) || 0;
      if (left > 0) { out.push(x); want.set(k, left - 1); }
    }
  }
  return out;
}

const isObjectList = (a: unknown[]): boolean => a.every(isPlainObject);

const entryMinutes = (list: unknown[]): number => list.reduce<number>((a, e) => a + (isPlainObject(e) && typeof e.minutes === 'number' ? e.minutes : 0), 0);
/** A topic/unit/revision whose total is simply the sum of its entries (nobody typed an "Override total"). */
const totalFollowsEntries = (o: unknown): boolean =>
  isPlainObject(o) && Array.isArray(o.timeEntries) && typeof o.timeSpent === 'number' && o.timeSpent === entryMinutes(o.timeEntries);

function arrayIdentityMap(items: unknown): Map<string, unknown> | null {
  if (!Array.isArray(items)) return null;
  const map = new Map<string, unknown>();
  for (const item of items) {
    const id = identityOf(item);
    if (!id || map.has(id)) return null; // not a keyed collection → treat as a value
    map.set(id, item);
  }
  return map;
}

interface Ctx {
  conflicts: MergeConflict[];
  depth: number;
  /** Which side wins a genuine disagreement (default: this device). */
  prefer: 'local' | 'remote';
}

function mergeValue(base: unknown, local: unknown, remote: unknown, path: string, ctx: Ctx): unknown {
  if (deepEqual(local, remote)) return local;

  const hasBase = base !== undefined;
  if (hasBase && deepEqual(base, local)) return remote;
  if (hasBase && deepEqual(base, remote)) return local;

  if (ctx.depth >= MAX_DEPTH) {
    ctx.conflicts.push({ path, base, local, remote, resolution: ctx.prefer });
    return ctx.prefer === 'remote' ? remote : local;
  }
  ctx.depth++;

  try {
    // Objects: merge key by key.
    if (isPlainObject(local) && isPlainObject(remote)) {
      const baseObj = isPlainObject(base) ? base : {};
      const out: Record<string, unknown> = {};
      const keys = new Set([...Object.keys(baseObj), ...Object.keys(local), ...Object.keys(remote)]);
      for (const key of keys) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
        const childPath = path ? `${path}.${key}` : key;
        const b = baseObj[key];
        const l = local[key];
        const r = remote[key];
        if (l === undefined && r === undefined) continue;
        // Deletion on one side, untouched on the other → deletion wins.
        if (l === undefined) {
          if (b !== undefined && deepEqual(b, r)) continue;
          out[key] = r;
          if (b !== undefined) ctx.conflicts.push({ path: childPath, base: b, local: undefined, remote: r, resolution: 'remote' });
          continue;
        }
        if (r === undefined) {
          if (b !== undefined && deepEqual(b, l)) continue;
          out[key] = l;
          if (b !== undefined) ctx.conflicts.push({ path: childPath, base: b, local: l, remote: undefined, resolution: 'local' });
          continue;
        }
        if (STAMP_KEYS.has(key) && typeof l === 'string' && typeof r === 'string') { out[key] = l >= r ? l : r; continue; }
        if (COUNTER_KEYS.has(key) && typeof l === 'number' && typeof r === 'number') {
          out[key] = typeof b === 'number' ? Math.max(0, b + (l - b) + (r - b)) : Math.max(l, r);
          continue;
        }
        out[key] = mergeValue(b, l, r, childPath, ctx);
      }
      // The total follows the MERGED entry list (so two devices deleting the same entry cannot subtract it twice).
      // A manual "Override total" on any side keeps the additive total above instead.
      if (Array.isArray(out.timeEntries) && typeof out.timeSpent === 'number'
        && totalFollowsEntries(local) && totalFollowsEntries(remote) && (base === undefined || totalFollowsEntries(base))) {
        out.timeSpent = entryMinutes(out.timeEntries);
      }
      return out;
    }

    // Keyed arrays: merge element by element, keeping the local order and
    // appending anything the other device added.
    if (Array.isArray(local) && Array.isArray(remote)) {
      // `timeEntries` items carry a date, but several entries may share one — a date is NOT their identity.
      const entriesList = /(^|\.)timeEntries$/.test(path);
      if (entriesList && isObjectList(local) && isObjectList(remote)) return mergeAsMultiset(base, local, remote);
      const baseMap = arrayIdentityMap(base) ?? new Map<string, unknown>();
      const localMap = arrayIdentityMap(local);
      const remoteMap = arrayIdentityMap(remote);
      if (!(localMap && remoteMap) && isObjectList(local) && isObjectList(remote) && (base === undefined || Array.isArray(base))) {
        return mergeAsMultiset(base, local, remote);
      }
      if (localMap && remoteMap) {
        const merged: unknown[] = [];
        const seen = new Set<string>();
        for (const [id, localItem] of localMap) {
          seen.add(id);
          if (!remoteMap.has(id)) {
            const b = baseMap.get(id);
            if (b !== undefined && deepEqual(localItem, b)) continue; // deleted remotely
            if (b !== undefined) {
              ctx.conflicts.push({ path: `${path}[${id}]`, base: b, local: localItem, remote: undefined, resolution: 'local' });
            }
            merged.push(localItem);
            continue;
          }
          merged.push(mergeValue(baseMap.get(id), localItem, remoteMap.get(id), `${path}[${id}]`, ctx));
        }
        for (const [id, remoteItem] of remoteMap) {
          if (seen.has(id)) continue;
          const b = baseMap.get(id);
          if (b !== undefined && deepEqual(remoteItem, b)) continue; // deleted locally
          if (b !== undefined) {
            ctx.conflicts.push({ path: `${path}[${id}]`, base: b, local: undefined, remote: remoteItem, resolution: 'remote' });
          }
          merged.push(remoteItem);
        }
        return merged;
      }
    }

    // Real disagreement on a scalar (or an unkeyed array): keep this device's
    // value, and tell the user precisely what the other device had.
    ctx.conflicts.push({ path, base, local, remote, resolution: ctx.prefer });
    return ctx.prefer === 'remote' ? remote : local;
  } finally {
    ctx.depth--;
  }
}

/**
 * `prefer` decides genuine disagreements. Normal syncing keeps this device's value; the very first
 * sync of a device that is joining an existing account prefers the account's value, because the
 * device's values are then usually just start-up defaults and must not overwrite real settings.
 */
export function mergeThreeWay<T = unknown>(base: unknown, local: unknown, remote: unknown, rootPath = '', prefer: 'local' | 'remote' = 'local'): MergeResult<T> {
  const ctx: Ctx = { conflicts: [], depth: 0, prefer };
  const value = mergeValue(base, local, remote, rootPath, ctx);
  return {
    value: value as T,
    conflicts: ctx.conflicts,
    conflictCount: ctx.conflicts.length,
  };
}

/** Human-readable one-liner used by the Sync Center conflict list. */
export function describeConflict(conflict: MergeConflict): string {
  const fmt = (v: unknown) => {
    if (v === undefined) return 'removed';
    if (v === null) return 'empty';
    if (typeof v === 'string') return v.length > 48 ? `${v.slice(0, 45)}…` : v;
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (Array.isArray(v)) return `${v.length} item${v.length === 1 ? '' : 's'}`;
    if (isPlainObject(v)) {
      const name = (v as Record<string, unknown>).name;
      if (typeof name === 'string') return name;
      return `${Object.keys(v).length} fields`;
    }
    return String(v);
  };
  return `${fmt(conflict.remote)} on the other device · kept ${fmt(conflict.local)} here`;
}
