// Building blocks shared by the desktop table and the phone cards.
import { useEffect, useState } from 'preact/hooks';
import { STATUSES, type Job, type ListingCheck, type Status } from '../../../shared/types.ts';
import { daysToClose, describeDays, formatDate, relativeTime } from '../lib/dates.ts';
import { isHttpUrl } from '../lib/format.ts';
import { store } from '../store.ts';

export function JobTitle({ job }: { job: Job }) {
  return isHttpUrl(job.url) ? (
    <a class="job-title" href={job.url} target="_blank" rel="noopener noreferrer">
      {job.title}
    </a>
  ) : (
    <span class="job-title">{job.title}</span>
  );
}

export function NewBadge({ job }: { job: Job }) {
  return job.status === 'New – review' ? <span class="badge badge-new">New</span> : null;
}

export function ClosedWarning({ check }: { check: ListingCheck | undefined }) {
  if (check?.flag !== 'closed-while-to-apply') return null;
  return (
    <div class="warning" role="note">
      ⚠ Listing closed{check.closedSince ? ` ${relativeTime(check.closedSince)}` : ''} while still “To apply”
    </div>
  );
}

export function ClosingDate({ job, today }: { job: Job; today: string }) {
  const d = daysToClose(job.closingDate, today);
  if (!job.closingDate || d === null) return <span class="muted">—</span>;
  const cls = d < 0 ? 'past' : d <= 7 ? 'soon' : '';
  return (
    <span class={`closing ${cls}`}>
      {formatDate(job.closingDate)}
      <span class="closing-rel">{d < 0 ? `closed ${describeDays(d)}` : describeDays(d)}</span>
    </span>
  );
}

export function ListingBadge({ check, now }: { check: ListingCheck | undefined; now: Date }) {
  const status = check?.listingStatus ?? 'unknown';
  const tip = check
    ? `Checked ${relativeTime(check.lastChecked, now)}${check.reason ? ` (${check.reason})` : ''}`
    : 'Not checked yet';
  return (
    <span class={`badge listing-${status}`} title={tip}>
      {status}
      <span class="badge-sub">{check ? relativeTime(check.lastChecked, now) : 'never'}</span>
    </span>
  );
}

export function StatusSelect({ job }: { job: Job }) {
  if (store.state.readOnly)
    return <span class={`badge status-badge status-${STATUSES.indexOf(job.status)}`}>{job.status}</span>;
  return (
    <select
      class={`status-select status-${STATUSES.indexOf(job.status)}`}
      aria-label={`Status: ${job.title}`}
      value={job.status}
      onChange={(e) => store.editJob(job.id, { status: e.currentTarget.value as Status })}
    >
      {STATUSES.map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
    </select>
  );
}

export function DateApplied({ job }: { job: Job }) {
  if (store.state.readOnly)
    return job.dateApplied ? <span>{formatDate(job.dateApplied)}</span> : <span class="muted">—</span>;
  return (
    <input
      type="date"
      class="date-input"
      aria-label={`Date applied: ${job.title}`}
      value={job.dateApplied ?? ''}
      onChange={(e) => {
        const v = e.currentTarget.value || null;
        if (v !== (job.dateApplied ?? null)) store.editJob(job.id, { dateApplied: v });
      }}
    />
  );
}

/** Notes are saved on blur or with the Save button: never one commit per keystroke. */
export function NotesEditor({ job }: { job: Job }) {
  if (store.state.readOnly) return job.notes ? <p class="notes-text">{job.notes}</p> : <span class="muted">—</span>;
  return <NotesInput job={job} />;
}

function NotesInput({ job }: { job: Job }) {
  const saved = job.notes ?? '';
  const [draft, setDraft] = useState(saved);
  const [focused, setFocused] = useState(false);
  // Pick up remote changes unless the user is mid-edit.
  useEffect(() => {
    if (!focused) setDraft(saved);
  }, [saved]);
  const dirty = draft !== saved;
  const commit = () => {
    if (draft !== saved) store.editJob(job.id, { notes: draft });
  };
  return (
    <div class="notes">
      <textarea
        aria-label={`Notes: ${job.title}`}
        rows={2}
        value={draft}
        placeholder="Notes…"
        onFocus={() => setFocused(true)}
        onInput={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => {
          setFocused(false);
          commit();
        }}
      />
      {dirty && (
        <button type="button" class="btn btn-small" onMouseDown={(e) => e.preventDefault()} onClick={commit}>
          Save
        </button>
      )}
    </div>
  );
}
