import { useState } from 'react';
import { Brainstorm } from './components/Brainstorm.tsx';
import { Styles } from './components/Styles.tsx';
import { Quick } from './components/Quick.tsx';
import { Moodboard } from './components/Moodboard.tsx';

const TABS = [
  { id: 'brainstorm', label: 'Brainstorm', View: Brainstorm },
  { id: 'styles', label: 'Styles', View: Styles },
  { id: 'quick', label: 'Quick generate', View: Quick },
] as const;

export function App() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('brainstorm');
  const View = TABS.find((t) => t.id === tab)!.View;
  return (
    <div className="app">
      <aside className="left">
        <header>
          <h1>System X</h1>
          <nav>
            {TABS.map((t) => (
              <button key={t.id} className={tab === t.id ? 'tab active' : 'tab'} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </nav>
        </header>
        <div className="scroll">
          <View />
        </div>
      </aside>
      <main className="right">
        <Moodboard />
      </main>
    </div>
  );
}
