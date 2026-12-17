import type { StudyGoals } from '../types';

export interface PeriodGoalTargets {
  topicsGoal: number;
  hoursGoal: number;
  /** Pro-rata daily-pace expectation for the elapsed days so far (e.g. 17 days × 10/day = 170). */
  onTrackTopics: number;
  onTrackHours: number;
  isMonthlyGoal: boolean;
}

/** Shared monthly topic target used consistently across Home and Statistics. */
export function getMonthlyTopicGoal(goals: Pick<StudyGoals, 'monthlyTopics' | 'dailyTopics'>): number {
  return goals.monthlyTopics > 0 ? goals.monthlyTopics : goals.dailyTopics * 30;
}

export function computePeriodGoalTargets(
  goals: StudyGoals,
  totalDays: number,
  opts?: { isMonthPeriod?: boolean; isFullCalendarMonth?: boolean },
): PeriodGoalTargets {
  const days = Math.max(1, totalDays);
  const onTrackTopics = Math.round(goals.dailyTopics * days);
  const onTrackHours = Math.round(goals.dailyHours * days * 10) / 10;

  if (opts?.isMonthPeriod || opts?.isFullCalendarMonth) {
    return {
      topicsGoal: getMonthlyTopicGoal(goals),
      hoursGoal: goals.monthlyHours > 0 ? goals.monthlyHours : goals.dailyHours * 30,
      onTrackTopics,
      onTrackHours,
      isMonthlyGoal: true,
    };
  }

  if (days === 7) {
    return {
      topicsGoal: goals.weeklyTopics > 0 ? goals.weeklyTopics : onTrackTopics,
      hoursGoal: goals.weeklyHours > 0 ? goals.weeklyHours : onTrackHours,
      onTrackTopics,
      onTrackHours,
      isMonthlyGoal: false,
    };
  }

  return {
    topicsGoal: onTrackTopics,
    hoursGoal: onTrackHours,
    onTrackTopics,
    onTrackHours,
    isMonthlyGoal: false,
  };
}
