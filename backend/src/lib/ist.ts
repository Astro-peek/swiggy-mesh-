// =============================================================================
// src/lib/ist.ts — Deterministic Asia/Kolkata (+05:30) Time Helpers
// Zero UTC midnight drift for daily games, 10-coin caps, streaks, and 8 PM cutoffs
// =============================================================================

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function pad3(n: number): string {
  return String(n).padStart(3, '0');
}

/**
 * Formats a Date as an ISO 8601 timestamp explicitly in +05:30 (Asia/Kolkata).
 */
export function formatIstIso(date: Date = new Date()): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const yyyy = ist.getUTCFullYear();
  const mm = pad2(ist.getUTCMonth() + 1);
  const dd = pad2(ist.getUTCDate());
  const hh = pad2(ist.getUTCHours());
  const mi = pad2(ist.getUTCMinutes());
  const ss = pad2(ist.getUTCSeconds());
  const ms = pad3(ist.getUTCMilliseconds());
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}.${ms}+05:30`;
}

/**
 * Returns the YYYY-MM-DD calendar date in Asia/Kolkata for the given Date.
 */
export function getIstDate(date: Date = new Date()): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const yyyy = ist.getUTCFullYear();
  const mm = pad2(ist.getUTCMonth() + 1);
  const dd = pad2(ist.getUTCDate());
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Returns today's YYYY-MM-DD calendar date in Asia/Kolkata.
 */
export function getIstToday(): string {
  return getIstDate(new Date());
}

/**
 * Adds (or subtracts) whole calendar days to a YYYY-MM-DD IST date string.
 */
export function addDaysIst(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`;
}

/**
 * Returns the UTC ISO start (inclusive) and end (exclusive) of a given IST calendar day.
 */
export function getIstDayBoundsUtc(dateStr: string = getIstToday()): {
  startUtc: string;
  endUtc: string;
} {
  const start = new Date(`${dateStr}T00:00:00.000+05:30`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return {
    startUtc: start.toISOString(),
    endUtc: end.toISOString(),
  };
}

/**
 * Computes the next upcoming 8:00 PM IST pause cutoff timestamp (+05:30 ISO).
 */
export function getNextPauseCutoffIst(now: Date = new Date()): string {
  const today = getIstDate(now);
  const todayCutoff = new Date(`${today}T20:00:00.000+05:30`);
  if (now.getTime() < todayCutoff.getTime()) {
    return `${today}T20:00:00.000+05:30`;
  }
  const tomorrow = addDaysIst(today, 1);
  return `${tomorrow}T20:00:00.000+05:30`;
}

/**
 * Returns the exact prior-day 8:00 PM IST cutoff Date for a target meal_date (YYYY-MM-DD).
 */
export function getPauseCutoffForMealDate(mealDate: string): Date {
  const priorDay = addDaysIst(mealDate, -1);
  return new Date(`${priorDay}T20:00:00.000+05:30`);
}

/**
 * Returns the current hour (0-23) in IST.
 */
export function getIstHour(now: Date = new Date()): number {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return ist.getUTCHours();
}
