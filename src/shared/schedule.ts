const WAT_OFFSET_MS = 60 * 60 * 1000; // Africa/Lagos is UTC+1 year-round

function toWatDate(now: Date = new Date()): Date {
  return new Date(now.getTime() + WAT_OFFSET_MS);
}

/** YYYY-MM-DD in Africa/Lagos (WAT, UTC+1) */
export function getWatDateString(now: Date = new Date()): string {
  return toWatDate(now).toISOString().slice(0, 10);
}

/** YYYY-MM in Africa/Lagos (WAT, UTC+1) */
export function getWatMonthKey(now: Date = new Date()): string {
  return toWatDate(now).toISOString().slice(0, 7);
}

/** ISO week key YYYY-Www in WAT */
export function getWatWeekKey(now: Date = new Date()): string {
  const wat = toWatDate(now);
  const target = new Date(Date.UTC(wat.getUTCFullYear(), wat.getUTCMonth(), wat.getUTCDate()));
  const dayNr = (target.getUTCDay() + 6) % 7; // Monday = 0, Sunday = 6
  target.setUTCDate(target.getUTCDate() - dayNr + 3); // Nearest Thursday
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const firstDayNr = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNr + 3);
  const weekNumber = 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 86400000));
  return `${target.getUTCFullYear()}-W${String(weekNumber).padStart(2, "0")}`;
}

/**
 * Returns YYYY-MM-DD of the upcoming Wednesday payday batch in WAT.
 * If today is Wednesday before 09:00 WAT, returns today; otherwise returns next Wednesday.
 */
export function getNextWednesdayWat(now: Date = new Date()): string {
  const wat = toWatDate(now);
  const dow = wat.getUTCDay(); // 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
  const hour = wat.getUTCHours();

  let daysAhead = (3 - dow + 7) % 7;
  if (daysAhead === 0 && hour >= 9) {
    daysAhead = 7;
  }

  const wed = new Date(Date.UTC(wat.getUTCFullYear(), wat.getUTCMonth(), wat.getUTCDate() + daysAhead));
  return wed.toISOString().slice(0, 10);
}

export function addDaysIso(isoTimestamp: string, days: number): string {
  const dt = new Date(isoTimestamp);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString();
}

export function daysRemaining(targetIso: string | null | undefined, now: Date = new Date()): number {
  if (!targetIso) return 0;
  const diffMs = new Date(targetIso).getTime() - now.getTime();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / 86400000);
}

export function formatNextWednesdayCountdown(now: Date = new Date()): string {
  const targetDate = getNextWednesdayWat(now);
  const targetMs = Date.parse(`${targetDate}T08:00:00Z`); // 08:00 UTC = 09:00 WAT Wednesday payday
  const diffMs = Math.max(0, targetMs - now.getTime());
  const totalMinutes = Math.ceil(diffMs / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const mins = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  return `${Math.max(1, mins)}m`;
}

export function formatReadableDate(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return "—";
  const d = isoOrDate.length === 10 ? new Date(`${isoOrDate}T12:00:00Z`) : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return isoOrDate;
  return d.toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Lagos",
  });
}
