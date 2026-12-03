import { useState } from 'preact/hooks';
import { store, type LoadError } from '../store.ts';
import { TokenForm, TokenSteps } from './Settings.tsx';

/** First screen: simple username + password login, then the read-only dashboard. */
export function LoginScreen({ error }: { error: LoadError | null }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [keep, setKeep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const missing = false;

  const submit = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage(null);
    const err = await store.login(username, password, keep);
    setBusy(false);
    if (err) {
      setMessage(err);
      setPassword('');
    }
  };

  return (
    <main class="connect">
      <div class="card connect-card">
        <h1>Job tracker</h1>

        {error ? (
          <div class="error-box" role="alert">
            <strong>The data couldn't be loaded.</strong>
            <p>{error.message}</p>
            <div class="form-actions">
              <button type="button" class="btn" onClick={() => void store.signOut()}>
                Sign out
              </button>
              <button type="button" class="btn btn-primary" onClick={() => void store.connect()}>
                Try again
              </button>
            </div>
          </div>
        ) : (
          <form class="login-form" onSubmit={submit}>
            <label>
              <span>Username</span>
              <input
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellcheck={false}
                required
                value={username}
                onInput={(e) => setUsername(e.currentTarget.value)}
              />
            </label>
            <label>
              <span>Password</span>
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                required
                value={password}
                onInput={(e) => setPassword(e.currentTarget.value)}
              />
            </label>
            <label class="check">
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.currentTarget.checked)} />
              Keep me signed in on this device
            </label>
            {message && (
              <p class="form-error" role="alert">
                {message}
              </p>
            )}
            <button type="submit" class="btn btn-primary btn-block" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        )}

        {!error && (
          <div class="advanced">
            <button type="button" class="link-btn" aria-expanded={advanced || missing} onClick={() => setAdvanced(!advanced)}>
              Owner: edit with a GitHub token
            </button>
            {(advanced || missing) && (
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
