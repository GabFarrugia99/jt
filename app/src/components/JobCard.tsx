import type { Job } from '../../../shared/types.ts';
import { formatSalary } from '../lib/format.ts';
import type { SortKey } from '../lib/jobs.ts';
import {
  ClosedWarning,
  ClosingDate,
  DateApplied,
  JobTitle,
  ListingBadge,
  NewBadge,
  NotesEditor,
  StatusSelect,
} from './JobFields.tsx';
import { rowClass, type ListProps } from './JobTable.tsx';

const SORTS: { k: SortKey; label: string }[] = [
  { k: 'closingDate', label: 'Closing date' },
  { k: 'title', label: 'Title' },
  { k: 'company', label: 'Company' },
  { k: 'salary', label: 'Salary' },
  { k: 'status', label: 'Status' },
  { k: 'lastChecked', label: 'Last checked' },
];

/** Phone layout: one card per job with the same controls as the table. */
export function JobCards(p: ListProps) {
  return (
    <div class="job-cards">
      <div class="card-sort">
        <label class="field-inline">
          <span>Sort by</span>
          <select value={p.sortKey} onChange={(e) => p.onSort(e.currentTarget.value as SortKey)}>
            {SORTS.map((s) => (
              <option key={s.k} value={s.k}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          class="btn"
          aria-label={p.sortDir === 'asc' ? 'Sorted ascending, switch to descending' : 'Sorted descending, switch to ascending'}
          onClick={() => p.onSort(p.sortKey)}
        >
          {p.sortDir === 'asc' ? '▲ Asc' : '▼ Desc'}
        </button>
      </div>
      {p.jobs.map((job) => (
        <JobCard key={job.id} job={job} {...p} />
      ))}
    </div>
  );
}

function JobCard({ job, ...p }: ListProps & { job: Job }) {
  const check = p.checks[job.id];
  const salary = formatSalary(job.salaryMin, job.salaryMax);
  const cat = p.showCategory?.(job.category);
  return (
    <article class={`card job-card ${rowClass(job, p.checks, p.today)}`} data-job-id={job.id}>
      <header class="job-card-head">
        <div>
          <JobTitle job={job} /> <NewBadge job={job} />
          <div class="muted">
            {job.company}
            {job.location ? ` · ${job.location}` : ''}
            {cat ? ` · ${cat}` : ''}
          </div>
        </div>
        <ListingBadge check={check} now={p.now} />
      </header>
      <ClosedWarning check={check} />
      <dl class="job-card-facts">
        <div>
          <dt>Salary</dt>
          <dd>{salary || '—'}</dd>
        </div>
        <div>
          <dt>Closing</dt>
          <dd>
            <ClosingDate job={job} today={p.today} />
          </dd>
        </div>
        {job.fitNote && (
          <div class="span-2">
            <dt>Fit note</dt>
            <dd>{job.fitNote}</dd>
          </div>
        )}
      </dl>
      <div class="job-card-controls">
        <label>
          <span>Status</span>
          <StatusSelect job={job} />
        </label>
        <label>
          <span>Date applied</span>
          <DateApplied job={job} />
        </label>
      </div>
      <NotesEditor job={job} />
    </article>
  );
}
