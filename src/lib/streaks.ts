import { todayKey as utcTodayKey } from './dates';

function previousDayKey(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().split('T')[0];
}

/**
 * Consecutive reading days ending today or yesterday. Session dates are stored
 * as UTC midnight of the day they were logged for; `todayKey` is the reader's
 * local date (YYYY-MM-DD) and defaults to the UTC date.
 */
export function calculateStreak(sessionDates: Date[], todayKey: string = utcTodayKey()): number {
  if (sessionDates.length === 0) return 0;

  const uniqueDays = new Set<string>();
  for (const date of sessionDates) {
    const dayKey = date.toISOString().split('T')[0];
    uniqueDays.add(dayKey);
  }

  const sortedDays = Array.from(uniqueDays).sort().reverse();

  if (sortedDays[0] !== todayKey && sortedDays[0] !== previousDayKey(todayKey)) {
    return 0;
  }

  let streak = 1;
  for (let i = 1; i < sortedDays.length; i++) {
    if (sortedDays[i] === previousDayKey(sortedDays[i - 1])) {
      streak++;
    } else {
      break;
    }
  }

  return streak;
}

export function getTodayPages(
  sessions: { date: Date; pagesRead: number }[],
  todayKey: string = utcTodayKey(),
): number {
  return sessions
    .filter((session) => new Date(session.date).toISOString().split('T')[0] === todayKey)
    .reduce((sum, session) => sum + session.pagesRead, 0);
}
