import { useState } from 'preact/hooks';
import { defaultRepo, loadRepo } from '../storage.ts';
import { store } from '../store.ts';
import { Modal } from './Modal.tsx';

export const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';

export function TokenSteps() {
  return (
    <ol class="steps">
      <li>
        Open{' '}
        <a href={TOKEN_URL} target="_blank" rel="noopener noreferrer">
          GitHub → New fine-grained token
        </a>
        .
      </li>
      <li>
        Under <strong>Repository access</strong> choose <em>Only select repositories</em> and pick this repository.
      </li>
      <li>
        Under <strong>Permissions → Repository permissions</strong> set <em>Contents</em> to <em>Read and write</em>.
      </li>
      <li>Paste the token below. It stays in this browser and is only sent to api.github.com.</li>
    </ol>
  );
}

/** Owner sign-in with their own GitHub token (edits the live data in the repo). */
export function TokenForm({ onDone }: { onDone?: () => void }) {
  const d = defaultRepo();
  const [token, setToken] = useState('');
  const [repo, setRepo] = useState(loadRepo());
  const [keep, setKeep] = useState(false);

  const submit = (e: Event) => {
    e.preventDefault();
    if (!token.trim()) return;
    const r = { owner: repo.owner.trim() || d.owner, name: repo.name.trim() || d.name, branch: repo.branch.trim() || d.branch };
    setToken('');
    onDone?.();
    void store.useToken(token, r, keep);
  };

  return (
    <form class="form-grid" onSubmit={submit} autoComplete="off">
      <label class="span-2">
        <span>GitHub token</span>
        <input
          type="password"
          autoComplete="off"
          spellcheck={false}
          placeholder="github_pat_…"
          value={token}
          onInput={(e) => setToken(e.currentTarget.value)}
        />
      </label>
      <label>
        <span>Repo owner</span>
        <input value={repo.owner} placeholder={d.owner} onInput={(e) => setRepo({ ...repo, owner: e.currentTarget.value })} />
      </label>
      <label>
        <span>Repo name</span>
        <input value={repo.name} placeholder={d.name} onInput={(e) => setRepo({ ...repo, name: e.currentTarget.value })} />
      </label>
      <label>
        <span>Branch</span>
        <input value={repo.branch} placeholder={d.branch} onInput={(e) => setRepo({ ...repo, branch: e.currentTarget.value })} />
      </label>
      <label class="check span-2">
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.currentTarget.checked)} />
        Keep me signed in on this device
      </label>
      <div class="form-actions span-2">
        <button type="submit" class="btn btn-primary" disabled={!token.trim()}>
          Use this token
        </button>
      </div>
    </form>
  );
}

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const repo = loadRepo();
  return (
    <Modal title="Settings" onClose={onClose}>
      <div class="settings">
        <p>
          Connected to{' '}
          <strong>
            {repo.owner}/{repo.name}
          </strong>{' '}
          <span class="muted">(branch {repo.branch})</span>
        </p>
        <div class="form-actions">
          <button
            type="button"
            class="btn btn-danger"
            onClick={() => {
              onClose();
              void store.signOut();
            }}
          >
            Sign out
          </button>
        </div>
        <p class="muted small">Signing out removes the token from this browser and goes back to the read-only view.</p>
        <details class="advanced">
          <summary>Use a different GitHub token</summary>
          <TokenSteps />
          <TokenForm onDone={onClose} />
        </details>
      </div>
    </Modal>
  );
}
