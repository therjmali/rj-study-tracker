import { useCallback, type MutableRefObject } from 'react';
import type { DbStudySession, Subject } from '../types';
import { addUnitEntry, deleteUnitEntry, editUnitEntry, resetUnitTime, setUnitTotal, unitDates, unitMirrorSessionIds } from '../lib/unitTime';

export interface UnitTimeActions {
  add: (subjectId: string, unitId: string, minutes: number, date: string, note?: string, time?: string) => void;
  edit: (subjectId: string, unitId: string, idx: number, minutes: number, note?: string, date?: string, time?: string) => void;
  remove: (subjectId: string, unitId: string, idx: number) => void;
  setTotal: (subjectId: string, unitId: string, minutes: number) => void;
  reset: (subjectId: string, unitId: string) => void;
}

/**
 * Edits a unit's time exactly like a topic's: the entry list is the record. After an entry goes away, the leftover
 * "Unit study session" copies the old logger saved are deleted too, so nothing ghost-counts later.
 */
export function useUnitTimeActions(opts: {
  latestSubjectsRef: MutableRefObject<Subject[]>;
  updateSubjects: (s: Subject[]) => void;
  dbSessionsRef: MutableRefObject<DbStudySession[]>;
  purgeSessions: (ids: string[]) => void;
}): UnitTimeActions {
  const { latestSubjectsRef, updateSubjects, dbSessionsRef, purgeSessions } = opts;

  const unitOf = (subs: Subject[], sId: string, uId: string) => subs.find(s => s.id === sId)?.units.find(u => u.id === uId);

  /** Drop mirrors on days where the unit no longer has any entry. */
  const cleanMirrors = useCallback((subs: Subject[], sId: string, uId: string, dates: string[] | 'all') => {
    const unit = unitOf(subs, sId, uId);
    if (!unit) return;
    const left = unitDates(unit);
    const ids = dates === 'all'
      ? unitMirrorSessionIds(dbSessionsRef.current, uId)
      : [...new Set(dates)].filter(d => !left.has(d)).flatMap(d => unitMirrorSessionIds(dbSessionsRef.current, uId, d));
    if (ids.length) purgeSessions(ids);
  }, [dbSessionsRef, purgeSessions]);

  const commit = useCallback((next: Subject[]) => updateSubjects(next), [updateSubjects]);

  return {
    add: useCallback((sId, uId, minutes, date, note, time) => {
      commit(addUnitEntry(latestSubjectsRef.current, sId, uId, { date, minutes, note, time }));
    }, [commit, latestSubjectsRef]),
    edit: useCallback((sId, uId, idx, minutes, note, date, time) => {
      const before = unitOf(latestSubjectsRef.current, sId, uId)?.timeEntries?.[idx]?.date;
      const next = editUnitEntry(latestSubjectsRef.current, sId, uId, idx, { minutes, note, date, time });
      commit(next);
      if (before && date && before !== date) cleanMirrors(next, sId, uId, [before]);
    }, [commit, cleanMirrors, latestSubjectsRef]),
    remove: useCallback((sId, uId, idx) => {
      const date = unitOf(latestSubjectsRef.current, sId, uId)?.timeEntries?.[idx]?.date;
      const next = deleteUnitEntry(latestSubjectsRef.current, sId, uId, idx);
      commit(next);
      if (date) cleanMirrors(next, sId, uId, [date]);
    }, [commit, cleanMirrors, latestSubjectsRef]),
    setTotal: useCallback((sId, uId, minutes) => commit(setUnitTotal(latestSubjectsRef.current, sId, uId, minutes)), [commit, latestSubjectsRef]),
    reset: useCallback((sId, uId) => {
      const next = resetUnitTime(latestSubjectsRef.current, sId, uId);
      commit(next);
      cleanMirrors(next, sId, uId, 'all');
    }, [commit, cleanMirrors, latestSubjectsRef]),
  };
}
