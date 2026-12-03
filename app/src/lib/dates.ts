// Date helpers. All "day" maths works on plain YYYY-MM-DD strings so results do not
// depend on the time of day; callers pass `today` explicitly to keep them testable.

const DAY_MS = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Local calendar date as YYYY-MM-DD. */
export function todayISO(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function dayNumber(iso: string): number | null {
  const m = ISO_DATE.exec(iso.slice(0, 10));
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(t) ? null : Math.round(t / DAY_MS);
}

/** Whole days from `today` until `closingDate` (negative when past). null if unknown. */
export function daysToClose(closingDate: string | null | undefined, today: string): number | null {
  if (!closingDate) return null;
  const c = dayNumber(closingDate);
  const t = dayNumber(today);
  return c === null || t === null ? null : c - t;
}

/** "in 5 days", "today", "2 days ago". */
export function describeDays(days: number): string {
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

/** Coarse relative time such as "just now", "5 min ago", "3 h ago", "2 days ago". */
export function relativeTime(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return 'never';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return 'unknown';
  const s = Math.round((now.getTime() - t) / 1000);
  if (s < 0) return 'just now';
  if (s < 60) return 'just now';
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** "3 Dec 2026" from an ISO date or timestamp (rendered in UTC for plain dates). */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const n = dayNumber(iso);
  if (n === null) return iso;
  return new Date(n * DAY_MS).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
