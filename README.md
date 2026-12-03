# jt: job-application dashboard

A personal dashboard for tracking job applications in Malta. It's a static Preact app, with a GitHub Actions job that checks every hour whether each listing is still open.

- **Categories** are based on the candidate's skills: PA & Executive Assistant, Corporate & Maritime Admin, Compliance/KYC & Onboarding, and Accounts & Office Management. You can edit them in `data/config.json`.
- **Data** lives in this private repo as JSON. The site itself contains no data: it loads the files through the GitHub API using your token.
- **Hourly job** (`.github/workflows/check-listings.yml`) records whether each listing is open, closed or unknown. New roles are found by a daily Claude routine (or, optionally, the built-in board scan). It never changes your status, date applied or notes.

```
app/                 Preact + Vite dashboard (index.html, src/)
shared/              Types, stable ids, closed-listing detection, merge logic, GitHub API client
scripts/             check-listings.ts (hourly), scan-boards.ts, import.ts (CSV), seed-data.ts
data/
  config.json        Categories, keywords, job boards, closed phrases, checker settings
  jobs.json          Jobs and companies, including your status, date applied and notes
  checks.json        Written only by the hourly job: listingStatus, lastChecked, flags
  history.json       Append-only log of status changes, new jobs and snapshots
tests/unit/          Vitest: detection, merge (hourly job vs your edits), GitHub client, parsers
tests/e2e/           Playwright: changes a status in the UI with the GitHub API mocked
.github/workflows/   check-listings.yml (hourly), deploy.yml (GitHub Pages), ci.yml (PRs)
```

## Privacy: who can see what

**A GitHub Pages site is always public**, even when the repo is private. Access-controlled Pages is only available on GitHub Enterprise Cloud. So the site contains **no job data**, only the app and an `auth.json` file.

- `auth.json` holds a fine-grained GitHub token (Contents read/write on this repo only), **encrypted** with the login password. It uses AES-256-GCM, with the key derived from the password via PBKDF2-SHA256 (600,000 iterations). The username is bound in as well.
- The **login screen** (username `lisinda`) decrypts the token in the browser. The dashboard then loads and saves `data/*.json` straight from this private repo. A wrong username or password decrypts nothing, so visitors see only the login form.
- **The protection is only as strong as the password**, because anyone can download `auth.json` and try passwords offline. Use a long passphrase of four or more random words or 16+ characters, not a short or reused password.
- The deploy fails if the token or password appears anywhere in the build, or if job data was bundled.

The candidate's CV and personal details are not stored anywhere in this repo.

## Setup

### 1. The repo

The repo must be **private**. Settings → General → Danger zone → Change visibility, if needed.

### 2. Host the app

Pick one:

**A. GitHub Pages (needs GitHub Pro, Team or Enterprise for a private repo)**
1. Settings → Pages → Build and deployment → Source: **GitHub Actions**.
2. Settings → Secrets and variables → Actions → **Variables** → New variable `DEPLOY_TO_PAGES` = `true`.
3. Actions → *Deploy to GitHub Pages* → Run workflow. The site URL appears in the run summary, usually `https://<user>.github.io/jt/`.

**B. Cloudflare Pages (free, works from a private repo on GitHub Free)**
1. In the Cloudflare dashboard, go to Workers & Pages → Create → Pages → Connect to Git, and pick this repo.
2. Framework preset: *None*. Build command: `npm run build`. Build output directory: `dist`.
3. Environment variables (optional, these are the defaults): `VITE_REPO_OWNER=GabFarrugia99`, `VITE_REPO_NAME=jt`, `VITE_REPO_BRANCH=main`.
   Add `DASHBOARD_PASSWORD` and `DASHBOARD_TOKEN` as encrypted variables too (see step 3); the build uses them to create `auth.json`.
4. To put a real login in front of the site later, add Cloudflare Access (free for small teams) on the Pages domain.

Leave `DEPLOY_TO_PAGES` unset with option B, so the GitHub Pages workflow stays off.

### 3. Set up the login

1. **Create the token the site will use.** Go to https://github.com/settings/personal-access-tokens/new and create a **fine-grained** token named `jt dashboard`. Set an expiration (90 days is sensible). Under Repository access, choose **Only select repositories** → `jt`. Under Permissions → Repository permissions, set **Contents: Read and write** and leave everything else at *No access*.
2. **Add two repository secrets** in Settings → Secrets and variables → Actions → **Secrets** → New repository secret:
   - `DASHBOARD_TOKEN`: the token from step 1.
   - `DASHBOARD_PASSWORD`: the password Lisinda will type. Make it a long passphrase.
3. Optionally, to use a username other than `lisinda`, add the **Variable** `DASHBOARD_USERNAME`.
4. Run *Deploy to GitHub Pages* from the Actions tab. Then open the site and sign in.

To **change the password** or **renew the token**, update the secret and re-run the deploy. Signed-in devices keep working until they sign out or the old token expires. To lock everyone out at once, revoke the token on GitHub.

Notes:
- "Keep me signed in on this device" stores the decrypted token in that browser's `localStorage`. Without it, the session ends when the tab closes. Don't tick it on a shared computer.
- A strict Content-Security-Policy only allows connections to this site and `api.github.com`. The page loads no third-party scripts and renders data as text, never as HTML.
- The owner can still use a personal token instead: Login screen → *Advanced: use a GitHub token*.

### 4. The hourly job

There's nothing to set up. The workflow uses the built-in `GITHUB_TOKEN` (with `contents: write`) and runs at minute 17 of every hour.

- **Run it now:** Actions → *Check listings* → Run workflow. Untick "scan" to only check the existing listings, or tick "dry run" to write nothing.
- **Each run's summary** (checked, open/closed/unknown, newly closed, new jobs, errors per site) appears on the run page.
- It **skips committing** when nothing changed apart from timestamps.
- It's **polite**: one request per URL per run, 3 s between requests, a 15 s timeout, and a clear user agent. LinkedIn, Indeed and Glassdoor are never fetched, because their terms forbid it and they block bots. Their listings show *unknown*.
- **Playwright** is only installed and used when a job has `"needsJs": true`.

**Limits to know about:**
- **Scheduled runs are best-effort.** They often start 5–30+ minutes late at busy times, and occasionally get skipped. The dashboard shows when the last check ran.
- **Auto-disable after 60 days without activity** applies only to **public** repos, so a private repo is unaffected. If you ever make the repo public and the workflow gets disabled, re-enable it from the Actions tab. Your own status commits count as activity.
- **Actions minutes:** private repos get 2,000 free minutes a month on Free (3,000 on Pro). Each run is billed rounded up to a whole minute, so hourly comes to roughly 720–1,000 minutes a month. To halve that, change the cron to `17 */2 * * *`.

### 5. Data

The repo ships with `data/jobs.json`, seeded with 20 roles that were live on 3 Dec 2026 (from Jobhound, Keepmeposted, GRS Recruitment and AIMS International), plus five companies to approach. There are three ways to add more:
- **In the dashboard:** use the **Add job** button. A LinkedIn link pasted here is stored, but the hourly check never fetches it.
- **Daily Claude scan:** a scheduled Claude routine searches Maltese job boards each morning and pushes new matches to `data/jobs.json` with the status **New – review**. It skips ids that already exist and never edits existing jobs.
- **Built-in board scan (fallback, off by default):** set `"scanBoards": true` in `data/config.json` to have the hourly job parse the boards in `boards` every 6 hours using `categories.keywords` and `excludeKeywords`.
- **CSV import** (export your spreadsheet to CSV first): `npm run import -- path/to/jobs.csv`, then commit `data/jobs.json`. Ids are stable (a hash of the listing URL, or of category + company + title), so re-importing updates listing details without creating duplicates and never touches your status, date applied or notes.

## How saving works

When you change a status, date applied or notes, the dashboard:
1. Fetches `data/jobs.json` with its SHA, applies only your change to that one job, and saves it back with the SHA.
2. If the hourly job committed in between, GitHub rejects the stale SHA (409/422). The app then re-fetches and re-applies your change on top, retrying a few times.
3. Appends `{type: "status-change", at, jobId, from, to}` to `data/history.json` in the same way.

The hourly job writes its results to `data/checks.json`, so the two never edit the same fields. When a listing closes while your status is *To apply*, it's flagged in the dashboard, and your status is left alone.

## Development

```bash
npm ci
npm run dev              # http://localhost:5173/?demo=1 loads the local data/*.json (dev only)
npm test                 # unit tests
npm run test:e2e         # Playwright e2e (GitHub API mocked)
npm run typecheck
npm run check -- --local --dry-run --limit 5   # run the listing check locally without writing
```

### Alternatives considered for saving

| Option | Why it wasn't chosen |
|---|---|
| Cloudflare Worker holding the token | The token wouldn't be in the browser, but the Worker still needs its own login, and it's a second service to run. Worth revisiting together with Cloudflare Access. |
| GitHub Issues as a write queue | Each change takes minutes, needs a manual click, and is visible to anyone who can see the repo's issues. |
