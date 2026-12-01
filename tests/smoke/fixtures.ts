import type { Subject, SubTopic, DbStudySession } from '../../src/types';

const day = (offset: number) => { const d = new Date(); d.setDate(d.getDate() - offset); return d.toLocaleDateString('en-CA'); };
export const TODAY = day(0), YESTERDAY = day(1);

export function makeTopic(over: Partial<SubTopic> & { id: string; name: string }): SubTopic {
  return {
    srNo: 1, status: 'incomplete', completed: false, difficulty: 'Medium', importance: 'Medium', starred: false,
    timeSpent: 0, timeEntries: [], notes: '', tags: [], revisions: {},
    ...over,
  } as unknown as SubTopic;
}

/** Two subjects, three units, a mix of completed / in-progress topics, revisions and time entries. */
export function makeSubjects(): Subject[] {
  const done = makeTopic({ id: 't1', name: 'Anatomy of Heart', completed: true, status: 'complete', completedDate: TODAY, completedTime: '09:10', timeSpent: 40,
    timeEntries: [{ date: TODAY, minutes: 40, time: '08:30', status: 'complete' } as any],
    revisions: { R1: { status: 'complete', completedDate: TODAY, completedTime: '18:00', timeSpent: 20, timeEntries: [{ date: TODAY, minutes: 20, time: '17:40' }] } as any } });
  const wip = makeTopic({ id: 't2', name: 'Cardiac Cycle', timeSpent: 15, timeEntries: [{ date: YESTERDAY, minutes: 15, time: '20:00', status: 'incomplete' } as any] });
  const fresh = makeTopic({ id: 't3', name: 'ECG Basics' });
  const t4 = makeTopic({ id: 't4', name: 'Hypertension', completed: true, status: 'complete', completedDate: YESTERDAY, timeSpent: 25, timeEntries: [{ date: YESTERDAY, minutes: 25, time: '10:00', status: 'complete' } as any] });
  return [
    { id: 's1', name: 'Anatomy & Physiology', shortName: 'ANAT', color: '#3b82f6', icon: '🫀', units: [
      { id: 'u1', name: 'Unit 1: Cardiovascular', subTopics: [done, wip, fresh] } as any,
      { id: 'u2', name: 'Unit 2: Respiratory', subTopics: [makeTopic({ id: 't5', name: 'Lungs' })] } as any,
    ] } as any,
    { id: 's2', name: 'Medical Surgical Nursing', shortName: 'MSN', color: '#ef4444', icon: '🏥', units: [
      { id: 'u3', name: 'Unit 1: Disorders', subTopics: [t4] } as any,
    ] } as any,
  ];
}

export function makeSessions(): DbStudySession[] {
  return [
    { id: 'ss1', date: TODAY, minutes: 30, type: 'Other', subjectId: 's1', subjectName: 'ANAT', description: '[MCQ] heart quiz', startTime: '20:00' },
    { id: 'ss2', date: TODAY, minutes: 40, type: 'Topic', subjectId: 's1', topicId: 't1', unitId: 'u1', description: '[Stopwatch] Anatomy of Heart', startTime: '08:30' },
  ] as unknown as DbStudySession[];
}
