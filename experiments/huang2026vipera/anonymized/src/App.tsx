import { useState } from 'react';
import { GeneratePanel } from './components/GeneratePanel';
import { GraphView } from './components/GraphView';
import { Gallery } from './components/Gallery';
import { ChartList } from './components/ChartList';
import { SpecifyPanel } from './panels/SpecifyPanel';
import { DiscoverPanel } from './panels/DiscoverPanel';
import { VariantsPanel } from './panels/VariantsPanel';
import { SubsetPanel } from './panels/SubsetPanel';
import { ReportPanel } from './panels/ReportPanel';
import { resetState, useStore } from './store';

const TABS = [
  { id: 'specify', label: 'Add dimension', hint: 'P2' },
  { id: 'discover', label: 'Discover', hint: 'P3–4' },
  { id: 'variants', label: 'Prompt variants', hint: 'P5' },
  { id: 'subset', label: 'Subset', hint: 'P6' },
  { id: 'report', label: 'Report', hint: 'P8' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export function App() {
  const [tab, setTab] = useState<TabId>('specify');
  const hasGraph = useStore((s) => s.graphHistory.length > 0);
  const busy = useStore((s) => s.busy);
  const anyBusy = Object.keys(busy).length > 0;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <strong>System X</strong>
          <span className="muted">— see what an image generator does with your prompt</span>
        </div>
        <div className="topbar-actions">
          {anyBusy && <span className="spinner" aria-label="working" />}
          <button
            className="ghost"
            onClick={() => {
              if (confirm('Start a new session? Current images, graph and charts will be cleared.')) resetState();
            }}
          >
            New session
          </button>
        </div>
      </header>
      <main className="layout">
        <aside className="col left">
          <GeneratePanel />
          <GraphView />
        </aside>
        <section className="col center">
          <Gallery />
        </section>
        <aside className="col right">
          <nav className="tabs" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                className={tab === t.id ? 'tab active' : 'tab'}
                onClick={() => setTab(t.id)}
                disabled={!hasGraph && t.id !== 'report'}
                title={t.hint}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <div className="panel">
            {!hasGraph ? (
              <p className="muted">Generate images first. The tools here work on the image set and its concept graph.</p>
            ) : tab === 'specify' ? (
              <SpecifyPanel />
            ) : tab === 'discover' ? (
              <DiscoverPanel />
            ) : tab === 'variants' ? (
              <VariantsPanel />
            ) : tab === 'subset' ? (
              <SubsetPanel />
            ) : (
              <ReportPanel />
            )}
          </div>
          <ChartList />
        </aside>
      </main>
    </div>
  );
}
