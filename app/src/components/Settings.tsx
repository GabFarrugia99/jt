import { useState } from 'preact/hooks';
import { maskToken } from '../lib/format.ts';
import { defaultRepo, forgetToken, loadRepo, loadToken, saveRepo, saveToken } from '../storage.ts';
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
        Under <strong>Permissions → Repository permissions</strong> set <em>Contents</em> to <em>Read and write</em>{' '}
        (nothing else is needed).
      </li>
      <li>Generate the token, copy it and paste it below. It stays in this browser only.</li>
    </ol>
  );
}

/** The settings form. Used inside the modal and on the connect screen. */
export function SettingsForm({ onDone }: { onDone?: () => void }) {
  const [token, setToken] = useState('');
  const [stored, setStored] = useState(loadToken());
  const [repo, setRepo] = useState(loadRepo());
  const d = defaultRepo();

  const save = (e: Event) => {
    e.preventDefault();
    if (token.trim()) saveToken(token);
    saveRepo({
      owner: repo.owner.trim() || d.owner,
      name: repo.name.trim() || d.name,
      branch: repo.branch.trim() || d.branch,
    });
    setToken('');
    setStored(loadToken());
    onDone?.();
    void store.connect();
  };

  const forget = () => {
    forgetToken();
    setStored('');
    setToken('');
    onDone?.();
    void store.connect();
  };

  return (
    <form class="form-grid settings" onSubmit={save} autoComplete="off">
      <label class="span-2">
        <span>Personal access token</span>
        <input
          type="password"
          autoComplete="off"
          spellcheck={false}
          placeholder={stored ? `Saved token ${maskToken(stored)} — paste to replace` : 'github_pat_…'}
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
      <p class="muted small span-2">
        The token is kept in this browser's localStorage and only ever sent to api.github.com.{' '}
        <a href={TOKEN_URL} target="_blank" rel="noopener noreferrer">
          Create a fine-grained token
        </a>
      </p>
      <div class="form-actions span-2">
        {stored && (
          <button type="button" class="btn btn-danger" onClick={forget}>
            Forget token
          </button>
        )}
        <button type="submit" class="btn btn-primary">
          Save &amp; connect
        </button>
      </div>
    </form>
  );
}

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Settings" onClose={onClose}>
      <SettingsForm onDone={onClose} />
    </Modal>
  );
}
