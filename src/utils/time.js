/** Time helpers for server-owned clocks and Africa/Kigali reporting. */

export const addSeconds = (date, seconds) => new Date(date.getTime() + seconds * 1_000);

const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Kigali',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const weekdayFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Africa/Kigali',
  weekday: 'short',
});

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Midnight today in Africa/Kigali (UTC+2), as a Date. */
export function kigaliMidnight(date = new Date()) {
  const parts = Object.fromEntries(
    dateFormatter.formatToParts(date).map((part) => [part.type, part.value]),
  );
  return new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00+02:00`);
}

/** Midnight on the most recent Monday in Africa/Kigali, as a Date. */
export function kigaliWeekStart(date = new Date()) {
  const weekday = WEEKDAYS.indexOf(weekdayFormatter.format(date));
  const daysSinceMonday = weekday === -1 ? 0 : weekday;
  return new Date(kigaliMidnight(date).getTime() - daysSinceMonday * 86_400_000);
}
