// Markdown run summary: appended to $GITHUB_STEP_SUMMARY in Actions, printed to stdout otherwise.
import { appendFileSync } from 'node:fs';

export interface RunSummary {
  title: string;
  mode: string;
  checked: number;
  open: number;
  closed: number;
  unknown: number;
  newlyClosed: { id: string; title: string; company: string; reason: string }[];
  flagged: { id: string; title: string; company: string }[];
  added: { id: string; title: string; company: string; source: string }[];
  /** host -> reason -> count (unknown results other than skipped hosts, plus scan errors). */
  errorsByHost: Record<string, Record<string, number>>;
  skipped: number;
  wrote: string[];
  notes: string[];
}

export function emptySummary(title: string, mode: string): RunSummary {
  return { title, mode, checked: 0, open: 0, closed: 0, unknown: 0, newlyClosed: [], flagged: [], added: [], errorsByHost: {}, skipped: 0, wrote: [], notes: [] };
}

export function addHostError(s: RunSummary, host: string, reason: string): void {
  const h = (s.errorsByHost[host || '(invalid url)'] ??= {});
  h[reason] = (h[reason] ?? 0) + 1;
}

const esc = (t: string) => t.replace(/\|/g, '\\|');

export function renderSummary(s: RunSummary): string {
  const out: string[] = [];
  out.push(`## ${s.title}`, '');
  out.push(`Mode: ${s.mode}`, '');
  out.push('| Checked | Open | Closed | Unknown | Skipped hosts |', '|---:|---:|---:|---:|---:|');
  out.push(`| ${s.checked} | ${s.open} | ${s.closed} | ${s.unknown} | ${s.skipped} |`, '');
  const list = (head: string, rows: string[]) => {
    out.push(`### ${head} (${rows.length})`, '');
    if (rows.length) out.push(...rows.map((r) => `- ${r}`));
    else out.push('_none_');
    out.push('');
  };
  list('Newly closed', s.newlyClosed.map((j) => `${esc(j.title)} – ${esc(j.company)} (\`${j.reason}\`)`));
  list('Flagged: closed while "To apply"', s.flagged.map((j) => `${esc(j.title)} – ${esc(j.company)}`));
  list('New jobs added', s.added.map((j) => `${esc(j.title)} – ${esc(j.company)} (${j.source})`));
  const hosts = Object.keys(s.errorsByHost).sort();
  out.push(`### Errors per host (${hosts.length})`, '');
  if (hosts.length) {
    out.push('| Host | Reasons |', '|---|---|');
    for (const h of hosts) {
      const r = Object.entries(s.errorsByHost[h]!)
        .map(([k, v]) => `${esc(k)} ×${v}`)
        .join(', ');
      out.push(`| ${esc(h)} | ${r} |`);
    }
  } else out.push('_none_');
  out.push('');
  out.push(s.wrote.length ? `Wrote: ${s.wrote.join(', ')}` : 'Wrote: nothing (no changes)');
  for (const n of s.notes) out.push('', `> ${n}`);
  return out.join('\n') + '\n';
}

export function writeSummary(s: RunSummary): void {
  const md = renderSummary(s);
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) {
    try {
      appendFileSync(file, md);
      return;
    } catch {
      /* fall through to stdout */
    }
  }
  process.stdout.write('\n' + md);
}
