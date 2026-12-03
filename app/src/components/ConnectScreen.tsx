import type { LoadError } from '../store.ts';
import { loadRepo } from '../storage.ts';
import { SettingsForm, TokenSteps } from './Settings.tsx';

/** Shown with no token, or when the token can't read the repo. Never shows any data. */
export function ConnectScreen({ error }: { error: LoadError | null }) {
  const repo = loadRepo();
  return (
    <main class="connect">
      <div class="card connect-card">
        <h1>Job tracker</h1>
        {error ? (
          <div class="error-box" role="alert">
            <strong>Couldn't load the data.</strong>
            <p>{error.message}</p>
            <p class="muted small">
              Repository: {repo.owner}/{repo.name} (branch {repo.branch})
            </p>
          </div>
        ) : (
          <p>
            Connect your token. The data lives in a private GitHub repository, so this page needs a GitHub token to
            read and update it.
          </p>
        )}
        <TokenSteps />
        <SettingsForm />
      </div>
    </main>
  );
}
