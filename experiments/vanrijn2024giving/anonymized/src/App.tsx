import { useCallback, useEffect, useState } from 'react';
import type { Db } from '../shared/types.ts';
import { api } from './api.ts';
import { P1Sonify } from './views/P1Sonify.tsx';
import { LabelView } from './views/LabelView.tsx';
import { P4Descriptors } from './views/P4Descriptors.tsx';
import { RatingView } from './views/RatingView.tsx';
import { P7Profile } from './views/P7Profile.tsx';
import { P8Similar } from './views/P8Similar.tsx';
import { P9Profile } from './views/P9Profile.tsx';

export interface ViewProps {
  db: Db;
  setDb: (fn: (db: Db) => Db) => void;
  reload: () => Promise<void>;
}

const TABS = [
  { n: 1, label: 'Collection & sonify' },
  { n: 2, label: 'Label images' },
  { n: 3, label: 'Label sounds' },
  { n: 4, label: 'Descriptors' },
  { n: 5, label: 'Rate images' },
  { n: 6, label: 'Rate sounds' },
  { n: 7, label: 'Profile' },
  { n: 8, label: 'Similar items' },
  { n: 9, label: 'Find by profile' },
];

export function App() {
  const [db, setDbState] = useState<Db | null>(null);
  const [tab, setTab] = useState(() => Number(location.hash.slice(1)) || 1);
  const [err, setErr] = useState('');
  const reload = useCallback(async () => {
    try {
      setDbState(await api.state());
    } catch (e) {
      setErr(String(e));
    }
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);
  useEffect(() => {
    location.hash = String(tab);
  }, [tab]);

  if (!db) return <div className="loading">{err || 'Loading…'}</div>;
  const props: ViewProps = { db, setDb: (fn) => setDbState((d) => (d ? fn(d) : d)), reload };
  return (
    <div className="app">
      <header>
        <h1>System X <span>cross-modal collection studio</span></h1>
        <nav>
          {TABS.map((t) => (
            <button key={t.n} className={tab === t.n ? 'active' : ''} onClick={() => setTab(t.n)}>
              <b>{t.n}</b> {t.label}
            </button>
          ))}
        </nav>
      </header>
      <main>
        {tab === 1 && <P1Sonify {...props} />}
        {tab === 2 && <LabelView key="image" modality="image" {...props} />}
        {tab === 3 && <LabelView key="sound" modality="sound" {...props} />}
        {tab === 4 && <P4Descriptors {...props} />}
        {tab === 5 && <RatingView key="image" modality="image" {...props} />}
        {tab === 6 && <RatingView key="sound" modality="sound" {...props} />}
        {tab === 7 && <P7Profile {...props} />}
        {tab === 8 && <P8Similar {...props} />}
        {tab === 9 && <P9Profile {...props} />}
      </main>
    </div>
  );
}
