// Browser storage, always wrapped: storage can be blocked or throw (private mode).
// The session (GitHub token + repo) lives under one key each, in localStorage when the user ticks
// "Keep me signed in", otherwise in sessionStorage. The token is never logged or put in a URL.

const TOKEN_KEY = 'jt.token';
const REPO_KEY = 'jt.repo';
const TAB_KEY = 'jt.tab';
const VIEWER_KEY = 'jt.viewer';

export interface RepoSettings {
  owner: string;
  name: string;
  branch: string;
}

type Area = 'local' | 'session';

function area(a: Area): Storage | null {
  try {
    return a === 'local' ? localStorage : sessionStorage;
  } catch {
    return null;
  }
}
function get(a: Area, key: string): string | null {
  try {
    return area(a)?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
function set(a: Area, key: string, value: string | null): void {
  try {
    const s = area(a);
    if (!s) return;
    if (value === null) s.removeItem(key);
    else s.setItem(key, value);
  } catch {
    /* storage unavailable: keep working in memory */
  }
}
/** Session values: this tab's sessionStorage wins over localStorage. */
const getSession = (key: string) => get('session', key) ?? get('local', key);

export const loadToken = (): string => (getSession(TOKEN_KEY) ?? '').trim();

export function defaultRepo(): RepoSettings {
  const env = import.meta.env;
  return {
    owner: env.VITE_REPO_OWNER || 'GabFarrugia99',
    name: env.VITE_REPO_NAME || 'jt',
    branch: env.VITE_REPO_BRANCH || 'main',
  };
}

export function loadRepo(): RepoSettings {
  const d = defaultRepo();
  try {
    const raw = getSession(REPO_KEY);
    if (!raw) return d;
    const r = JSON.parse(raw) as Partial<RepoSettings>;
    return {
      owner: typeof r.owner === 'string' && r.owner ? r.owner : d.owner,
      name: typeof r.name === 'string' && r.name ? r.name : d.name,
      branch: typeof r.branch === 'string' && r.branch ? r.branch : d.branch,
    };
  } catch {
    return d;
  }
}

/** Store a signed-in session. `keep` = survive closing the browser (localStorage). */
export function saveSession(token: string, repo: RepoSettings, keep: boolean): void {
  signOut();
  const a: Area = keep ? 'local' : 'session';
  set(a, TOKEN_KEY, token.trim());
  set(a, REPO_KEY, JSON.stringify(repo));
}

/** Simple-login session flag (read-only viewer). */
export const loadViewer = (): boolean => getSession(VIEWER_KEY) === '1';
export function saveViewer(keep: boolean): void {
  signOut();
  set(keep ? 'local' : 'session', VIEWER_KEY, '1');
}

/** Clear every session (viewer and token) from both storage areas. */
export function signOut(): void {
  for (const a of ['local', 'session'] as const) {
    set(a, TOKEN_KEY, null);
    set(a, REPO_KEY, null);
    set(a, VIEWER_KEY, null);
  }
}

export const loadTab = (): string | null => get('local', TAB_KEY);
export const saveTab = (tab: string): void => set('local', TAB_KEY, tab);
