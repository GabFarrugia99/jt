import { useEffect, useState } from 'preact/hooks';
import { companyId } from '../../../shared/ids.ts';
import type { Company } from '../../../shared/types.ts';
import { isHttpUrl } from '../lib/format.ts';
import { store } from '../store.ts';

export const COMPANY_STATUSES: Company['status'][] = ['To research', 'To approach', 'Contacted', 'Replied', 'Not interested'];

function CompanyNotes({ c }: { c: Company }) {
  if (store.state.readOnly) return c.notes ? <p class="notes-text">{c.notes}</p> : <span class="muted">—</span>;
  return <CompanyNotesInput c={c} />;
}

function CompanyNotesInput({ c }: { c: Company }) {
  const saved = c.notes ?? '';
  const [draft, setDraft] = useState(saved);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(saved);
  }, [saved]);
  const commit = () => {
    if (draft !== saved) store.editCompany(c.id, { notes: draft });
  };
  return (
    <div class="notes">
      <textarea
        rows={2}
        aria-label={`Notes: ${c.name}`}
        placeholder="Notes…"
        value={draft}
        onFocus={() => setFocused(true)}
        onInput={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => {
          setFocused(false);
          commit();
        }}
      />
      {draft !== saved && (
        <button type="button" class="btn btn-small" onMouseDown={(e) => e.preventDefault()} onClick={commit}>
          Save
        </button>
      )}
    </div>
  );
}

function AddCompanyForm() {
  const [name, setName] = useState('');
  const [what, setWhat] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: Event) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return setError('Name is required.');
    if (url.trim() && !isHttpUrl(url.trim())) return setError('Website must start with http:// or https://');
    setBusy(true);
    setError(null);
    const err = await store.addCompany({
      id: companyId(n),
      name: n,
      what: what.trim(),
      url: url.trim() || null,
      status: 'To research',
      notes: '',
    });
    setBusy(false);
    if (err) setError(err);
    else {
      setName('');
      setWhat('');
      setUrl('');
    }
  };

  return (
    <form class="card add-company" onSubmit={submit}>
      <h3>Add a company</h3>
      <div class="form-grid">
        <label>
          <span>Name *</span>
          <input value={name} required onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <label>
          <span>What they do</span>
          <input value={what} onInput={(e) => setWhat(e.currentTarget.value)} />
        </label>
        <label>
          <span>Website</span>
          <input type="url" value={url} placeholder="https://…" onInput={(e) => setUrl(e.currentTarget.value)} />
        </label>
      </div>
      {error && <p class="form-error" role="alert">{error}</p>}
      <button type="submit" class="btn btn-primary" disabled={busy}>
        {busy ? 'Adding…' : 'Add company'}
      </button>
    </form>
  );
}

export function CompaniesView({ companies, isPhone, readOnly = false }: { companies: Company[]; isPhone: boolean; readOnly?: boolean }) {
  const rows = companies.map((c) => {
    const name = isHttpUrl(c.url) ? (
      <a href={c.url} target="_blank" rel="noopener noreferrer" class="job-title">
        {c.name}
      </a>
    ) : (
      <span class="job-title">{c.name}</span>
    );
    const select = readOnly ? (
      <span class="badge">{c.status}</span>
    ) : (
      <select
        aria-label={`Status: ${c.name}`}
        value={c.status}
        onChange={(e) => store.editCompany(c.id, { status: e.currentTarget.value as Company['status'] })}
      >
        {COMPANY_STATUSES.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
    );
    return { c, name, select };
  });

  return (
    <section aria-label="Companies to approach">
      {companies.length === 0 && <p class="empty">No companies yet.</p>}
      {isPhone ? (
        <div class="job-cards">
          {rows.map(({ c, name, select }) => (
            <article key={c.id} class="card job-card">
              <div>{name}</div>
              {c.what && <div class="muted">{c.what}</div>}
              <div class="job-card-controls">
                <label>
                  <span>Status</span>
                  {select}
                </label>
              </div>
              <CompanyNotes c={c} />
            </article>
          ))}
        </div>
      ) : (
        companies.length > 0 && (
          <div class="table-wrap">
            <table class="jobs">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>What they do</th>
                  <th>Status</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ c, name, select }) => (
                  <tr key={c.id}>
                    <td class="col-title">{name}</td>
                    <td>{c.what}</td>
                    <td>{select}</td>
                    <td class="col-notes">
                      <CompanyNotes c={c} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
      {!readOnly && <AddCompanyForm />}
    </section>
  );
}
