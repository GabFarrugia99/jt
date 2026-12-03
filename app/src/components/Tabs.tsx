export interface TabDef {
  id: string;
  label: string;
  count?: number;
}

export function Tabs(props: { tabs: TabDef[]; active: string; onChange: (id: string) => void }) {
  return (
    <nav class="tabs" role="tablist" aria-label="Job categories">
      {props.tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          class="tab"
          aria-selected={t.id === props.active}
          onClick={() => props.onChange(t.id)}
        >
          {t.label}
          {t.count !== undefined && <span class="tab-count">{t.count}</span>}
        </button>
      ))}
    </nav>
  );
}
