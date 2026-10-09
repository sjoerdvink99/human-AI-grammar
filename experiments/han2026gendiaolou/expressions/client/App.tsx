import { useEffect, useState } from 'react';
import { api } from './api';
import { Explore } from './Explore';
import { Create } from './Create';
import { Gallery } from './Gallery';
import type { HeritageSection, HistoricalScene, TaxonomyNode } from '../shared/types';

export interface HeritageData {
  heritageKnowledge: HeritageSection[];
  heritageTaxonomy: TaxonomyNode;
  historicalScenes: HistoricalScene[];
}

type Tab = 'explore' | 'create' | 'gallery';

export function App() {
  const [tab, setTab] = useState<Tab>('explore');
  const [heritage, setHeritage] = useState<HeritageData | null>(null);
  const [galleryVersion, setGalleryVersion] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    api<HeritageData>('/api/heritage').then(setHeritage).catch((e) => setError(e.message));
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">碉</span>
          <div>
            <div className="brand-title">Diaolou Studio</div>
            <div className="brand-sub">Kaiping heritage — explore, ask, imagine</div>
          </div>
        </div>
        <nav className="tabs">
          {(['explore', 'create', 'gallery'] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? 'tab active' : 'tab'} onClick={() => setTab(t)}>
              {t === 'explore' ? 'Explore & Ask' : t === 'create' ? 'Create a scene' : 'Gallery'}
            </button>
          ))}
        </nav>
      </header>
      {error && <div className="error">{error}</div>}
      <main>
        {heritage && <div hidden={tab !== 'explore'}><Explore heritage={heritage} /></div>}
        <div hidden={tab !== 'create'}><Create onSaved={() => setGalleryVersion((v) => v + 1)} /></div>
        {tab === 'gallery' && <Gallery version={galleryVersion} />}
      </main>
    </div>
  );
}
