import { useState } from 'react';
import type { Rect } from '../../shared/types';
import { EditPanel, GeneratePanel, HistoryPanel, JoinPanel, LayoutPanel, PriorPanel, RestylePanel } from './components/Panels';
import { Stage } from './components/Stage';
import { adjustPlacement } from './processes/p3_to_p7';
import { store, useStore } from './store';

const TABS = [
  ['generate', 'Generate'],
  ['prior', 'From image'],
  ['restyle', 'Restyle'],
  ['edit', 'Edit region'],
  ['layout', 'Placement'],
  ['history', 'History'],
] as const;
type Tab = (typeof TABS)[number][0];

export function App() {
  const s = useStore();
  const [tab, setTab] = useState<Tab>('generate');
  const [region, setRegion] = useState<Rect | null>(null);
  const [snap, setSnap] = useState(true);
  const [showSegments, setShowSegments] = useState(false);

  return (
    <div className="app">
      <header>
        <h1>Shared Meeting Environments</h1>
        <span className={`conn ${s.connected ? 'on' : ''}`}>{s.connected ? `${s.room.participants.length} in room` : 'connecting…'}</span>
      </header>
      <main>
        <div className="left">
          <Stage
            mode={tab === 'edit' ? 'region' : 'layout'}
            region={tab === 'edit' ? region : null}
            onRegion={setRegion}
            showSegments={showSegments}
            onLayoutCommitted={(layout, id) => store.setLayout(adjustPlacement(layout, id, store.room.foreground, snap && store.room.foreground.length > 0))}
          />
          <JoinPanel />
        </div>
        <aside>
          <nav>
            {TABS.map(([k, label]) => (
              <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{label}</button>
            ))}
          </nav>
          {/* Panels stay mounted so in-progress runs and earlier rounds survive tab switches. */}
          <div hidden={tab !== 'generate'}><GeneratePanel /></div>
          <div hidden={tab !== 'prior'}><PriorPanel /></div>
          <div hidden={tab !== 'restyle'}><RestylePanel /></div>
          <div hidden={tab !== 'edit'}><EditPanel region={region} onRegion={setRegion} /></div>
          <div hidden={tab !== 'layout'}><LayoutPanel snap={snap} setSnap={setSnap} showSegments={showSegments} setShowSegments={setShowSegments} /></div>
          <div hidden={tab !== 'history'}><HistoryPanel /></div>
        </aside>
      </main>
    </div>
  );
}
