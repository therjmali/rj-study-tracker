import { useMemo } from 'react';
import BottomSheet from '../shared/BottomSheet';
import StudyTimeCard from './topicSheet/StudyTimeCard';
import OverflowText from '../shared/OverflowText';
import type { Subject, SubTopic, Unit } from '../../types';
import type { UnitTimeActions } from '../../hooks/useUnitTimeActions';

const cleanName = (n: string) => n.replace(/\s*[—–-]?\s*#.*$/, '').trim() || n;

/**
 * A unit's study time — the SAME card as a topic's: Manual · Stopwatch · Countdown, the list of added time
 * (edit / delete every entry), Override total and Reset all. Changes apply instantly (no Save button).
 */
export default function UnitTimeSheet({ open, onClose, subject, unit, actions, onOpenFull }: {
  open: boolean; onClose: () => void;
  subject?: Subject; unit?: Unit;
  actions: UnitTimeActions;
  onOpenFull?: () => void;
}) {
  const draft = useMemo<SubTopic | null>(() => {
    if (!unit) return null;
    const entries = unit.timeEntries || [];
    return {
      id: unit.id, name: cleanName(unit.name), completed: false, notes: '', difficulty: 'Medium', important: false,
      timeSpent: typeof unit.timeSpent === 'number' ? unit.timeSpent : entries.reduce((a, e) => a + e.minutes, 0),
      timeEntries: entries,
    };
  }, [unit]);
  if (!subject || !unit || !draft) return null;
  const sId = subject.id, uId = unit.id;

  return (
    <BottomSheet open={open} onClose={onClose} title="⏱️ Unit study time">
      <div className="space-y-3" data-testid="unit-time-sheet">
        <div className="flex items-center gap-2 px-1">
          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: subject.color }} />
          <p className="text-xs font-bold text-foreground truncate">{subject.shortName}</p>
          <span className="text-muted-foreground">·</span>
          <OverflowText as="p" text={draft.name} className="text-xs text-muted-foreground flex-1 min-w-0">{draft.name}</OverflowText>
        </div>
        <StudyTimeCard
          unitLevel draft={draft} subjectId={sId} unitId={uId} subjectName={subject.shortName} onOpenFull={onOpenFull}
          addTime={(mins, date, note, time) => actions.add(sId, uId, mins, date || new Date().toLocaleDateString('en-CA'), note, time)}
          deleteTimeEntry={idx => actions.remove(sId, uId, idx)}
          editTimeEntry={(idx, mins, note, date, time) => actions.edit(sId, uId, idx, mins, note, date, time)}
          setField={(k, v) => {
            if (k === 'timeSpent') actions.setTotal(sId, uId, Number(v) || 0);
            else if (k === 'timeEntries' && Array.isArray(v) && v.length === 0) actions.reset(sId, uId);
          }}
        />
      </div>
    </BottomSheet>
  );
}
