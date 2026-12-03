// Writes <outDir>/auth.json: the GitHub token encrypted under the dashboard password (shared/vault.ts).
//
//   DASHBOARD_PASSWORD=… DASHBOARD_TOKEN=… [DASHBOARD_USERNAME=lisinda] npx tsx scripts/build-auth.ts [outDir=dist]
//
// Run after `vite build`. Repo owner/name/branch come from VITE_REPO_OWNER/NAME/BRANCH, else data/config.json.
// Without DASHBOARD_PASSWORD or DASHBOARD_TOKEN it writes nothing and exits 0 (local builds).
// It never prints the token or the password.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config } from '../shared/types.ts';
import { encryptVault, normaliseUsername } from '../shared/vault.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function main(): Promise<void> {
  const outDir = resolve(process.cwd(), process.argv[2] ?? 'dist');
  const out = resolve(outDir, 'auth.json');
  const env = process.env;
  const password = env.DASHBOARD_PASSWORD ?? '';
  const token = (env.DASHBOARD_TOKEN ?? '').trim();
  const username = normaliseUsername(env.DASHBOARD_USERNAME || 'lisinda');

  if (!password || !token) {
    const missing = [!password && 'DASHBOARD_PASSWORD', !token && 'DASHBOARD_TOKEN'].filter(Boolean).join(' and ');
    console.log(`build-auth: ${missing} not set; skipping auth.json (the site will say it is not configured).`);
    return;
  }
  if (password.length < 12) console.warn('build-auth: warning: the dashboard password is shorter than 12 characters.');

  let repo: Config['repo'] = { owner: 'GabFarrugia99', name: 'jt', branch: 'main' };
  const cfgPath = resolve(ROOT, 'data/config.json');
  if (existsSync(cfgPath)) repo = (JSON.parse(readFileSync(cfgPath, 'utf8')) as Config).repo ?? repo;
  const secret = {
    token,
    owner: env.VITE_REPO_OWNER || repo.owner,
    repo: env.VITE_REPO_NAME || repo.name,
    branch: env.VITE_REPO_BRANCH || repo.branch,
  };

  const file = await encryptVault(secret, username, password);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(out, JSON.stringify(file, null, 2) + '\n');
  console.log(
    `build-auth: wrote ${out} (repo ${secret.owner}/${secret.repo}@${secret.branch}, PBKDF2 ${file.iterations} iterations).`,
  );
}

main().catch((e) => {
  // Error messages from encryptVault never include the secret values.
  console.error('build-auth failed:', e instanceof Error ? e.message : 'unknown error');
  process.exit(1);
});
