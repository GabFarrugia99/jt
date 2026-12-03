import type { Summary } from '../lib/jobs.ts';

export function SummaryCards({ s }: { s: Summary }) {
  const cards: { label: string; value: number; hint: string; tone?: string }[] = [
    { label: 'Total jobs', value: s.total, hint: 'All tracked jobs' },
    { label: 'Applied', value: s.applied, hint: 'Applied, Interview or Offer' },
    { label: 'Interviews', value: s.interviews, hint: 'Status Interview' },
    { label: 'Offers', value: s.offers, hint: 'Status Offer' },
    { label: 'Closing ≤ 7 days', value: s.closingSoon, hint: 'Closing within a week, not rejected/closed', tone: s.closingSoon ? 'warn' : undefined },
    { label: 'Listings offline', value: s.offline, hint: 'The hourly check found the listing closed', tone: s.offline ? 'bad' : undefined },
  ];
  return (
    <section class="summary" aria-label="Summary">
      {cards.map((c) => (
        <div key={c.label} class={`card summary-card${c.tone ? ` tone-${c.tone}` : ''}`} title={c.hint}>
          <div class="summary-value">{c.value}</div>
          <div class="summary-label">{c.label}</div>
        </div>
      ))}
    </section>
  );
}
