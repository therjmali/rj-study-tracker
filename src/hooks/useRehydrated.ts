import { useEffect, useRef } from 'react';
import { onRehydrated } from '../platform/cloud/changeBus';

/**
 * Runs `refresh` whenever cloud data for one of `keys` has just been merged onto this device while the app is
 * open — for screens that keep their own copy of a synced key (read once into `useState`). Use it to re-read
 * the key; the app is never reloaded, so without this such a screen would show the old value until next launch.
 */
export function useRehydrated(keys: string | readonly string[], refresh: () => void): void {
  const latest = useRef(refresh);
  latest.current = refresh;
  const list = typeof keys === 'string' ? [keys] : [...keys];
  const signature = list.join('|');
  useEffect(() => onRehydrated(applied => {
    if (list.some(key => applied.has(key))) latest.current();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [signature]);
}
