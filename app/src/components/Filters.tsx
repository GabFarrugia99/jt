import { useState } from 'preact/hooks';
import { STATUSES, type Status } from '../../../shared/types.ts';
import { EMPTY_FILTERS, type JobFilters } from '../lib/jobs.ts';

interface Props {
  filters: JobFilters;
  onChange: (f: JobFilters) => void;
  shown: number;
  total: number;
  /** Phone: only the search box stays visible; the rest folds behind a toggle. */
  compact?: boolean;
}

export function Filters({ filters: f, onChange, shown, total, compact = false }: Props) {
  const [open, setOpen] = useState(false);
  const set = (patch: Partial<JobFilters>) => onChange({ ...f, ...patch });
  const toggle = (s: Status) =>
    set({ statuses: f.statuses.includes(s) ? f.statuses.filter((x) => x !== s) : [...f.statuses, s] });
  const active = JSON.stringify(f) !== JSON.stringify(EMPTY_FILTERS);
  const nActive =
    f.statuses.length +
    (f.minSalary ? 1 : 0) +
    (f.hideNoSalary ? 1 : 0) +
    (f.closingWithin ? 1 : 0) +
    (f.hidePastClosing ? 1 : 0);
  const showMore = !compact || open;

  return (
    <section class="filters" aria-label="Filters">
      <div class="filter-row">
        <input
          type="search"
          class="search"
          placeholder="Search title, company, notes…"
          aria-label="Search"
          value={f.search}
          onInput={(e) => set({ search: e.currentTarget.value })}
        />
        {compact && (
          <button type="button" class="btn" aria-expanded={open} onClick={() => setOpen(!open)}>
            Filters{nActive ? ` (${nActive})` : ''} {open ? '▴' : '▾'}
          </button>
        )}
        {showMore && (
          <>
            <label class="field-inline">
              <span>Min salary €</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={1000}
                placeholder="any"
                value={f.minSalary ?? ''}
                onInput={(e) => {
                  const v = e.currentTarget.valueAsNumber;
                  set({ minSalary: Number.isFinite(v) && v > 0 ? v : null });
                }}
              />
            </label>
            <label class="field-inline">
              <span>Closing</span>
              <select
                value={f.closingWithin === null ? '' : String(f.closingWithin)}
                onChange={(e) => set({ closingWithin: e.currentTarget.value ? Number(e.currentTarget.value) : null })}
              >
                <option value="">any time</option>
                <option value="7">within 7 days</option>
                <option value="14">within 14 days</option>
                <option value="30">within 30 days</option>
              </select>
            </label>
            <label class="check">
              <input
                type="checkbox"
                checked={f.hideNoSalary}
                onChange={(e) => set({ hideNoSalary: e.currentTarget.checked })}
              />
              Hide no-salary
            </label>
            <label class="check">
              <input
                type="checkbox"
                checked={f.hidePastClosing}
                onChange={(e) => set({ hidePastClosing: e.currentTarget.checked })}
              />
              Hide past closing
            </label>
          </>
        )}
      </div>
      <div class="filter-row chips" role="group" aria-label="Filter by status">
        {showMore &&
          STATUSES.map((s) => (
            <button key={s} type="button" class="chip" aria-pressed={f.statuses.includes(s)} onClick={() => toggle(s)}>
              {s}
            </button>
          ))}
        <span class="filter-count" aria-live="polite">
          {shown === total ? `${total} jobs` : `${shown} of ${total}`}
        </span>
        {active && (
          <button type="button" class="link-btn" onClick={() => onChange(EMPTY_FILTERS)}>
            Clear filters
          </button>
        )}
      </div>
    </section>
  );
}
