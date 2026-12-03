// Hand-rolled SVG line chart of status counts over time (history.json snapshots).
import { STATUSES, type HistoryFile, type Status, type StatusCounts } from '../../../shared/types.ts';
import { formatDate } from '../lib/dates.ts';

const W = 640;
const H = 240;
const M = { top: 12, right: 16, bottom: 30, left: 36 };
/** Terminal statuses are drawn dashed so identity never rests on colour alone. */
const DASHED: Status[] = ['Rejected', 'Closed'];

const cls = (s: Status) => `sc-${STATUSES.indexOf(s)}`;

function niceMax(n: number): number {
  if (n <= 5) return Math.max(1, n);
  const step = Math.pow(10, Math.floor(Math.log10(n)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * step >= n) return m * step;
  return 10 * step;
}

function Legend({ series, counts }: { series: Status[]; counts?: StatusCounts }) {
  return (
    <ul class="legend">
      {series.map((s) => (
        <li key={s} class={cls(s)}>
          <span class={`swatch${DASHED.includes(s) ? ' dashed' : ''}`} aria-hidden="true" />
          {s}
          {counts && <strong> {counts[s] ?? 0}</strong>}
        </li>
      ))}
    </ul>
  );
}

function CurrentBar({ counts }: { counts: StatusCounts }) {
  const series = STATUSES.filter((s) => (counts[s] ?? 0) > 0);
  const total = series.reduce((a, s) => a + (counts[s] ?? 0), 0);
  if (!total) return <p class="muted">No jobs yet.</p>;
  let x = 0;
  return (
    <>
      <svg class="chart bar" viewBox="0 0 640 28" preserveAspectRatio="none" role="img" aria-labelledby="bar-title">
        <title id="bar-title">
          Current status counts: {series.map((s) => `${s} ${counts[s]}`).join(', ')}
        </title>
        {series.map((s) => {
          const w = ((counts[s] ?? 0) / total) * 640;
          const r = (
            <rect key={s} class={`bar-seg ${cls(s)}`} x={x} y={0} width={Math.max(0, w - 2)} height={28} rx={4}>
              <title>{`${s}: ${counts[s]}`}</title>
            </rect>
          );
          x += w;
          return r;
        })}
      </svg>
      <Legend series={series} counts={counts} />
    </>
  );
}

export function ProgressChart({ history, current }: { history: HistoryFile; current: StatusCounts }) {
  const snaps = history.entries
    .flatMap((e) => (e.type === 'snapshot' ? [e] : []))
    .filter((e) => !Number.isNaN(Date.parse(e.at)))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  if (snaps.length < 2) {
    return (
      <div class="chart-wrap">
        <p class="muted small">
          The progress chart appears once there are at least two daily snapshots. Current counts:
        </p>
        <CurrentBar counts={current} />
      </div>
    );
  }

  const series = STATUSES.filter((s) => snaps.some((e) => (e.counts[s] ?? 0) > 0));
  const t0 = Date.parse(snaps[0]!.at);
  const t1 = Date.parse(snaps[snaps.length - 1]!.at);
  const yMax = niceMax(Math.max(1, ...snaps.flatMap((e) => series.map((s) => e.counts[s] ?? 0))));
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const x = (at: string) => M.left + (t1 === t0 ? iw / 2 : ((Date.parse(at) - t0) / (t1 - t0)) * iw);
  const y = (v: number) => M.top + ih - (v / yMax) * ih;
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * yMax)).filter((v, i, a) => a.indexOf(v) === i);
  const xTicks = snaps.length <= 3 ? snaps : [snaps[0]!, snaps[Math.floor(snaps.length / 2)]!, snaps[snaps.length - 1]!];
  const desc = `From ${formatDate(snaps[0]!.at)} to ${formatDate(snaps[snaps.length - 1]!.at)}. Latest: ${series
    .map((s) => `${s} ${snaps[snaps.length - 1]!.counts[s] ?? 0}`)
    .join(', ')}.`;

  return (
    <div class="chart-wrap">
      <svg class="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby="chart-title chart-desc">
        <title id="chart-title">Job status counts over time</title>
        <desc id="chart-desc">{desc}</desc>
        <g class="grid">
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={M.left} x2={W - M.right} y1={y(v)} y2={y(v)} />
              <text class="axis-label" x={M.left - 6} y={y(v) + 4} text-anchor="end">
                {v}
              </text>
            </g>
          ))}
          {xTicks.map((e, i) => (
            <text
              key={e.at}
              class="axis-label"
              x={x(e.at)}
              y={H - 8}
              text-anchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
            >
              {formatDate(e.at)}
            </text>
          ))}
        </g>
        {series.map((s) => (
          <g key={s} class={cls(s)}>
            <polyline
              class={`line${DASHED.includes(s) ? ' dashed' : ''}`}
              points={snaps.map((e) => `${x(e.at).toFixed(1)},${y(e.counts[s] ?? 0).toFixed(1)}`).join(' ')}
            />
            {snaps.map((e) => (
              <circle key={e.at} class="dot" cx={x(e.at)} cy={y(e.counts[s] ?? 0)} r={snaps.length > 40 ? 2 : 4}>
                <title>{`${formatDate(e.at)} · ${s}: ${e.counts[s] ?? 0}`}</title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
      <Legend series={series} />
      <details class="chart-table">
        <summary>Show data table</summary>
        <div class="table-wrap">
          <table class="jobs compact">
            <thead>
              <tr>
                <th>Date</th>
                {series.map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {snaps.map((e) => (
                <tr key={e.at}>
                  <td>{formatDate(e.at)}</td>
                  {series.map((s) => (
                    <td key={s}>{e.counts[s] ?? 0}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
