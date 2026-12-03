import { useEffect, useMemo, useState } from 'preact/hooks';
import { countStatuses } from '../../shared/merge.ts';
import { AddJobDialog } from './components/AddJobDialog.tsx';
import { CompaniesView } from './components/CompaniesView.tsx';
import { ErrorScreen, OwnerDialog } from './components/ErrorScreen.tsx';
import { Filters } from './components/Filters.tsx';
import { JobCards } from './components/JobCard.tsx';
import { JobTable } from './components/JobTable.tsx';
import { ProgressChart } from './components/ProgressChart.tsx';
import { SettingsDialog } from './components/Settings.tsx';
import { SummaryCards } from './components/SummaryCards.tsx';
import { Tabs, type TabDef } from './components/Tabs.tsx';
import { Toasts } from './components/Toasts.tsx';
import { useMediaQuery, useNow } from './hooks.ts';
import { relativeTime, todayISO } from './lib/dates.ts';
import { EMPTY_FILTERS, filterJobs, sortJobs, summarize, type JobFilters, type SortDir, type SortKey } from './lib/jobs.ts';
import { loadTab, saveTab } from './storage.ts';
import { store, useStore, type SaveState } from './store.ts';

const ALL = 'all';
const COMPANIES = 'companies';

function SaveIndicator({ save }: { save: SaveState }) {
  const text = { idle: '', saving: 'Saving…', saved: 'Saved', error: 'Save failed' }[save];
  return (
    <span class={`save-ind save-${save}`} role="status" aria-live="polite">
      {text}
    </span>
  );
}

export function App() {
  const s = useStore();
  const now = useNow();
  const today = todayISO(now);
  const isPhone = useMediaQuery('(max-width: 720px)');
  const [tab, setTab] = useState(() => loadTab() ?? ALL);
  const [filters, setFilters] = useState<JobFilters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'closingDate', dir: 'asc' });
  const [dialog, setDialog] = useState<'add' | 'settings' | 'owner' | null>(null);

  useEffect(() => {
    void store.connect();
  }, []);

  const jobs = s.jobs?.jobs ?? [];
  const checks = s.checks?.checks ?? {};
  const categories = s.config?.categories ?? [];

  const tabs: TabDef[] = useMemo(
    () => [
      ...categories.map((c) => ({ id: c.id, label: c.label, count: jobs.filter((j) => j.category === c.id).length })),
      { id: ALL, label: 'All jobs', count: jobs.length },
      { id: COMPANIES, label: 'Companies to approach', count: s.jobs?.companies.length ?? 0 },
    ],
    [categories, jobs, s.jobs?.companies.length],
  );
  const activeTab = tabs.some((t) => t.id === tab) ? tab : ALL;

  const tabJobs = useMemo(
    () => (activeTab === ALL ? jobs : jobs.filter((j) => j.category === activeTab)),
    [jobs, activeTab],
  );
  const visible = useMemo(
    () => sortJobs(filterJobs(tabJobs, filters, today), sort.key, sort.dir, checks),
    [tabJobs, filters, today, sort, checks],
  );
  const summary = useMemo(() => summarize(jobs, checks, today), [jobs, checks, today]);
  const counts = useMemo(() => countStatuses(jobs), [jobs]);
  const catLabel = useMemo(() => {
    const m = new Map(categories.map((c) => [c.id, c.label]));
    return (id: string) => m.get(id) ?? id;
  }, [categories]);

  if (s.phase === 'error') {
    return (
      <>
        <ErrorScreen error={s.error} readOnly={s.readOnly} />
        <Toasts toasts={s.toasts} />
      </>
    );
  }
  if (s.phase === 'loading' || !s.jobs) {
    return (
      <main class="connect">
        <p class="loading" role="status">
          Loading your jobs…
        </p>
      </main>
    );
  }

  const changeTab = (id: string) => {
    setTab(id);
    saveTab(id);
  };
  const onSort = (key: SortKey) =>
    setSort((cur) => (cur.key === key ? { key, dir: cur.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));

  const listProps = {
    jobs: visible,
    checks,
    today,
    now,
    sortKey: sort.key,
    sortDir: sort.dir,
    onSort,
    showCategory: activeTab === ALL ? catLabel : undefined,
  };

  return (
    <>
      <header class="topbar">
        <div class="brand">
          <h1>Job tracker</h1>
          {s.demo && <span class="badge badge-demo">demo data</span>}
        </div>
        <div class="topbar-meta">
          <span class="muted small" title={s.checks?.updatedAt || undefined}>
            Last check ran {relativeTime(s.checks?.updatedAt || null, now)}
          </span>
          {s.readOnly ? (
            <span class="muted small" title={s.generatedAt || undefined}>
              · Updated {relativeTime(s.generatedAt, now)}
            </span>
          ) : (
            <SaveIndicator save={s.save} />
          )}
        </div>
        <div class="topbar-actions">
          <button type="button" class="btn" onClick={() => void store.refresh()} disabled={s.refreshing}>
            {s.refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
          {s.readOnly ? (
            <button type="button" class="btn" onClick={() => setDialog('owner')}>
              <span class="hide-phone">Owner: </span>Edit
            </button>
          ) : (
            <>
              <button type="button" class="btn btn-primary" onClick={() => setDialog('add')}>
                + Add job
              </button>
              <button type="button" class="btn" onClick={() => setDialog('settings')} aria-label="Settings">
                ⚙ <span class="hide-phone">Settings</span>
              </button>
            </>
          )}
        </div>
      </header>

      <main class="content">
        <SummaryCards s={summary} />

        <details class="card progress" open={!isPhone}>
          <summary>Progress</summary>
          <ProgressChart history={s.history ?? { version: 1, entries: [] }} current={counts} />
        </details>

        <Tabs tabs={tabs} active={activeTab} onChange={changeTab} />

        {activeTab === COMPANIES ? (
          <CompaniesView companies={s.jobs.companies} isPhone={isPhone} readOnly={s.readOnly} />
        ) : (
          <>
            <Filters filters={filters} onChange={setFilters} shown={visible.length} total={tabJobs.length} compact={isPhone} />
            {visible.length === 0 ? (
              <p class="empty">No jobs match these filters.</p>
            ) : isPhone ? (
              <JobCards {...listProps} />
            ) : (
              <JobTable {...listProps} />
            )}
          </>
        )}
      </main>

      {dialog === 'add' && (
        <AddJobDialog
          categories={categories}
          defaultCategory={activeTab !== ALL && activeTab !== COMPANIES ? activeTab : undefined}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'settings' && <SettingsDialog onClose={() => setDialog(null)} />}
      {dialog === 'owner' && <OwnerDialog onClose={() => setDialog(null)} />}
      <Toasts toasts={s.toasts} />
    </>
  );
}
