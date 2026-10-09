import { useState } from 'react';
import { useProject } from './store';
import { usePipeline } from './pipeline';
import { NarrativeView } from './views/NarrativeView';
import { IllustrationView } from './views/IllustrationView';
import { DataView } from './views/DataView';
import { ChartView } from './views/ChartView';
import { LayoutView } from './views/LayoutView';
import { ExportView } from './views/ExportView';

const TABS = [
  { id: 'narrative', label: 'Narrative', sub: 'processes 1–2', View: NarrativeView },
  { id: 'illustrations', label: 'Illustrations', sub: 'processes 3–4', View: IllustrationView },
  { id: 'data', label: 'Data', sub: 'processes 5–6', View: DataView },
  { id: 'charts', label: 'Charts & animation', sub: 'processes 7–10', View: ChartView },
  { id: 'layout', label: 'Layout', sub: 'processes 11–12', View: LayoutView },
  { id: 'export', label: 'Export', sub: 'process 13', View: ExportView },
] as const;

export function App() {
  const { project, reset } = useProject();
  const { pending } = usePipeline();
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('narrative');
  const s = project.script;
  const done: Record<string, boolean> = {
    narrative: !!s,
    illustrations: !!s && s.clips.every((c) => project.illustrations[c.id]),
    data: Object.keys(project.chartData).length > 0,
    charts: Object.keys(project.animations).length > 0,
    layout: !!s && s.clips.every((c) => project.narrativeLayouts[c.id]),
    export: false,
  };
  const View = TABS.find((t) => t.id === tab)!.View;
  const bg = Object.values(pending);
  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">System&nbsp;X<span>financial data-video studio</span></div>
        {TABS.map((t, i) => (
          <button key={t.id} className={`step ${tab === t.id ? 'active' : ''} ${done[t.id] ? 'done' : ''}`} onClick={() => setTab(t.id)}>
            <span className="num">{done[t.id] ? '✓' : i + 1}</span>
            <span>{t.label}<small>{t.sub}</small></span>
          </button>
        ))}
        {bg.length > 0 && <div className="bg-tasks"><span className="spinner" /> {bg.length} background task{bg.length > 1 ? 's' : ''}<br /><small>{bg[0]}</small></div>}
        <span className="spacer" />
        {s && <div className="story-title">{s.title}</div>}
        <button className="ghost small" onClick={() => confirm('Start a new project? Current work will be cleared.') && reset()}>New project</button>
      </aside>
      <main>
        <View key={tab} />
      </main>
    </div>
  );
}
