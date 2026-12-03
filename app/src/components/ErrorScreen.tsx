import { useState } from 'preact/hooks';
import { store, type LoadError } from '../store.ts';
import { Modal } from './Modal.tsx';
import { TokenForm, TokenSteps } from './Settings.tsx';

/** Shown when the first load fails: the public data.json, or the live data with the owner's token. */
export function ErrorScreen({ error, readOnly }: { error: LoadError | null; readOnly: boolean }) {
  const [owner, setOwner] = useState(false);
  return (
    <main class="connect">
      <div class="card connect-card">
        <h1>Job tracker</h1>
        <div class="error-box" role="alert">
          <strong>The data couldn't be loaded.</strong>
          <p>{error?.message ?? 'Unexpected error.'}</p>
          <div class="form-actions">
            {!readOnly && (
              <button type="button" class="btn" onClick={() => void store.signOut()}>
                Sign out
              </button>
            )}
            <button type="button" class="btn btn-primary" onClick={() => void store.connect()}>
              Try again
            </button>
          </div>
        </div>
        {readOnly && (
          <div class="advanced">
            <button type="button" class="link-btn" aria-expanded={owner} onClick={() => setOwner(!owner)}>
              Owner: edit with a GitHub token
            </button>
            {owner && (
              <>
                <TokenSteps />
                <TokenForm />
              </>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

/** Owner sign-in from the public view: paste a GitHub token to edit the live data. */
export function OwnerDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Owner sign-in" onClose={onClose}>
      <div class="settings advanced">
        <p class="muted">Everyone else sees this list read-only. To change statuses, notes or add jobs, sign in with your own GitHub token.</p>
        <TokenSteps />
        <TokenForm onDone={onClose} />
      </div>
    </Modal>
  );
}
