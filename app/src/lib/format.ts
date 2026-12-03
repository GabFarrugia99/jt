// Formatting helpers for display. Pure functions, no DOM.

function k(n: number): string {
  if (Math.abs(n) < 1000) return `€${Math.round(n)}`;
  const v = n / 1000;
  const s = Number.isInteger(v) ? String(v) : v.toFixed(1).replace(/\.0$/, '');
  return `€${s}k`;
}

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** "€30k–€35k", "€30k+", "up to €35k", "€30k" or "" when unknown. */
export function formatSalary(min?: number | null, max?: number | null): string {
  const hasMin = isNum(min) && min > 0;
  const hasMax = isNum(max) && max > 0;
  if (hasMin && hasMax) return min === max ? k(min) : `${k(min)}–${k(max)}`;
  if (hasMin) return `${k(min)}+`;
  if (hasMax) return `up to ${k(max)}`;
  return '';
}

/** True only for absolute http(s) URLs: anything else is rendered as plain text. */
export function isHttpUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Last 4 characters of a secret, for display only. */
export function maskToken(token: string): string {
  return token.length <= 4 ? '••••' : `••••${token.slice(-4)}`;
}
