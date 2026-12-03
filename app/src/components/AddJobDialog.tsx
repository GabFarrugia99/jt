import { useState } from 'preact/hooks';
import type { Category } from '../../../shared/types.ts';
import { isHttpUrl } from '../lib/format.ts';
import { store } from '../store.ts';
import { Modal } from './Modal.tsx';

interface Props {
  categories: Category[];
  defaultCategory?: string;
  onClose: () => void;
}

const num = (s: string): number | null => {
  const n = Number(s);
  return s.trim() && Number.isFinite(n) && n > 0 ? n : null;
};

export function AddJobDialog({ categories, defaultCategory, onClose }: Props) {
  const [f, setF] = useState({
    title: '',
    company: '',
    url: '',
    category: defaultCategory ?? categories[0]?.id ?? '',
    location: '',
    salaryMin: '',
    salaryMax: '',
    closingDate: '',
    notes: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: Event) => setF({ ...f, [k]: (e.currentTarget as HTMLInputElement).value });

  const submit = async (e: Event) => {
    e.preventDefault();
    const title = f.title.trim();
    const company = f.company.trim();
    const url = f.url.trim();
    if (!title || !company) return setError('Title and company are required.');
    if (url && !isHttpUrl(url)) return setError('The listing URL must start with http:// or https://');
    const min = num(f.salaryMin);
    const max = num(f.salaryMax);
    if (min !== null && max !== null && min > max) return setError('Salary min is larger than max.');
    setBusy(true);
    setError(null);
    const err = await store.addJob({
      title,
      company,
      url: url || null,
      category: f.category,
      location: f.location.trim() || undefined,
      salaryMin: min,
      salaryMax: max,
      closingDate: f.closingDate || null,
      notes: f.notes.trim(),
    });
    setBusy(false);
    if (err) setError(err);
    else {
      store.toast('info', `Added “${title}”.`);
      onClose();
    }
  };

  return (
    <Modal title="Add job" onClose={onClose}>
      <form class="form-grid" onSubmit={submit}>
        <label class="span-2">
          <span>Title *</span>
          <input required value={f.title} onInput={set('title')} />
        </label>
        <label>
          <span>Company *</span>
          <input required value={f.company} onInput={set('company')} />
        </label>
        <label>
          <span>Category</span>
          <select value={f.category} onChange={set('category')}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label class="span-2">
          <span>Listing URL</span>
          <input type="url" placeholder="https://…" value={f.url} onInput={set('url')} />
        </label>
        <label>
          <span>Location</span>
          <input value={f.location} onInput={set('location')} />
        </label>
        <label>
          <span>Closing date</span>
          <input type="date" value={f.closingDate} onInput={set('closingDate')} />
        </label>
        <label>
          <span>Salary min (€/yr)</span>
          <input type="number" inputMode="numeric" min={0} step={500} value={f.salaryMin} onInput={set('salaryMin')} />
        </label>
        <label>
          <span>Salary max (€/yr)</span>
          <input type="number" inputMode="numeric" min={0} step={500} value={f.salaryMax} onInput={set('salaryMax')} />
        </label>
        <label class="span-2">
          <span>Notes</span>
          <textarea rows={3} value={f.notes} onInput={set('notes')} />
        </label>
        {error && (
          <p class="form-error span-2" role="alert">
            {error}
          </p>
        )}
        <div class="form-actions span-2">
          <button type="button" class="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" class="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Add job'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
