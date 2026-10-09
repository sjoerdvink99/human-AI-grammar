import { useShallow } from 'zustand/react/shallow';
import { useStore, type Tab } from './store.ts';
import { AnalysisProvider } from './analysis.tsx';
import { GenerateView } from './components/GenerateView.tsx';
import { ExploreView } from './components/ExploreView.tsx';
import { ClusterView } from './components/ClusterView.tsx';
import { PolyphonicView } from './components/PolyphonicView.tsx';
import { ExportsView } from './components/ExportsView.tsx';

const TABS: [Tab, string][] = [
  ['generate', 'Generate'],
  ['explore', 'Explore'],
  ['clusters', 'Clusters'],
  ['poly', 'Polyphony'],
  ['exports', 'Exports'],
];

export function App() {
  const tab = useStore((s) => s.tab);
  const set = useStore((s) => s.set);
  const counts = useStore(useShallow((s) => ({ samples: s.samples.filter((x) => s.activeSessions.includes(x.session)).length, poly: s.polySamples.length, exports: s.exports.length, running: s.generation.running })));
  const badge: Partial<Record<Tab, string>> = {
    explore: counts.samples ? String(counts.samples) : '',
    poly: counts.poly ? String(counts.poly) : '',
    exports: counts.exports ? String(counts.exports) : '',
    generate: counts.running ? '…' : '',
  };
  return (
    <AnalysisProvider>
      <header className="app-header">
        <div className="brand">
          System X <span>· generate, explore &amp; select music motifs</span>
        </div>
        <nav>
          {TABS.map(([t, label]) => (
            <button key={t} className={tab === t ? 'on' : ''} onClick={() => set({ tab: t })}>
              {label}
              {badge[t] && <span className="badge">{badge[t]}</span>}
            </button>
          ))}
        </nav>
      </header>
      <div className="app-body">
        {tab === 'generate' && <GenerateView />}
        {tab === 'explore' && <ExploreView />}
        {tab === 'clusters' && <ClusterView />}
        {tab === 'poly' && <PolyphonicView />}
        {tab === 'exports' && <ExportsView />}
      </div>
    </AnalysisProvider>
  );
}
