import type { Job } from '../../../shared/types.ts';
import { formatSalary } from '../lib/format.ts';
import { isClosingSoon, type Checks, type SortDir, type SortKey } from '../lib/jobs.ts';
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

export interface ListProps {
  jobs: Job[];
  checks: Checks;
  today: string;
  now: Date;
  sortKey: SortKey;
  sortDir: SortDir;
  onSort: (key: SortKey) => void;
  showCategory?: (id: string) => string | null;
}

export function rowClass(job: Job, checks: Checks, today: string): string {
  const c: string[] = [];
  if (isClosingSoon(job, today)) c.push('is-closing');
  if (checks[job.id]?.listingStatus === 'closed') c.push('is-offline');
  return c.join(' ');
}

function Th(props: { k: SortKey; label: string; p: ListProps }) {
  const on = props.p.sortKey === props.k;
  return (
    <th aria-sort={on ? (props.p.sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" class="sort-btn" onClick={() => props.p.onSort(props.k)}>
        {props.label}
        <span class="sort-ind" aria-hidden="true">
          {on ? (props.p.sortDir === 'asc' ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </th>
  );
}

export function JobTable(p: ListProps) {
  return (
    <div class="table-wrap">
      <table class="jobs">
        <thead>
          <tr>
            <Th k="title" label="Title" p={p} />
            <Th k="company" label="Company" p={p} />
            <th>Location</th>
            <Th k="salary" label="Salary" p={p} />
            <Th k="closingDate" label="Closing" p={p} />
            <Th k="lastChecked" label="Listing" p={p} />
            <th>Fit note</th>
            <Th k="status" label="Status" p={p} />
            <th>Applied</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>
          {p.jobs.map((job) => {
            const check = p.checks[job.id];
            const cat = p.showCategory?.(job.category);
            return (
              <tr key={job.id} class={rowClass(job, p.checks, p.today)} data-job-id={job.id}>
                <td class="col-title">
                  <JobTitle job={job} /> <NewBadge job={job} />
                  {cat && <div class="muted small">{cat}</div>}
                  <ClosedWarning check={check} />
                </td>
                <td>{job.company}</td>
                <td>{job.location ?? ''}</td>
                <td class="nowrap">{formatSalary(job.salaryMin, job.salaryMax) || <span class="muted">—</span>}</td>
                <td class="nowrap">
                  <ClosingDate job={job} today={p.today} />
                </td>
                <td>
                  <ListingBadge check={check} now={p.now} />
                </td>
                <td class="col-fit">{job.fitNote ?? ''}</td>
                <td>
                  <StatusSelect job={job} />
                </td>
                <td>
                  <DateApplied job={job} />
                </td>
                <td class="col-notes">
                  <NotesEditor job={job} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
