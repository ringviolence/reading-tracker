/** Cookie holding the browser's IANA time zone, set by <TimeZoneCookie />. */
export const TIME_ZONE_COOKIE = 'tz';

/** Today's date as YYYY-MM-DD in the given IANA time zone, falling back to UTC. */
export function todayKey(timeZone?: string | null): string {
  if (timeZone) {
    try {
      // en-CA formats as YYYY-MM-DD.
      return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
    } catch {
      // Unknown time zone: fall through to UTC.
    }
  }
  return new Date().toISOString().split('T')[0];
}

/** Today's date as YYYY-MM-DD in the browser's local time zone. Client-side only. */
export function localTodayKey(): string {
  const now = new Date();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${m}-${d}`;
}
