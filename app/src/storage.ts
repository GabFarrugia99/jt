// localStorage access, always wrapped: storage can be blocked or throw (private mode).
// The token lives under exactly one key and is never logged or put in a URL.

const TOKEN_KEY = 'jt.token';
const REPO_KEY = 'jt.repo';
const TAB_KEY = 'jt.tab';

export interface RepoSettings {
  owner: string;
  name: string;
  branch: string;
}

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function set(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: keep working in memory */
  }
}

export const loadToken = (): string => (get(TOKEN_KEY) ?? '').trim();
export const saveToken = (token: string): void => set(TOKEN_KEY, token.trim() || null);
export const forgetToken = (): void => set(TOKEN_KEY, null);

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
    const raw = get(REPO_KEY);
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

export function saveRepo(r: RepoSettings): void {
  const d = defaultRepo();
  const same = r.owner === d.owner && r.name === d.name && r.branch === d.branch;
  set(REPO_KEY, same ? null : JSON.stringify(r));
}

export const loadTab = (): string | null => get(TAB_KEY);
export const saveTab = (tab: string): void => set(TAB_KEY, tab);
