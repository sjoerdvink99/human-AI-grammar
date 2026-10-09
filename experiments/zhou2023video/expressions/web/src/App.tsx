import { useEffect, useState } from 'react';
import { api, type Meta } from './api';
import { TrainingLibrary } from './TrainingLibrary';
import { AssessmentsView } from './Assessment';
import { AnimationLibrary } from './AnimationLibrary';

type Tab = 'assess' | 'exemplars' | 'animations';

export function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [tab, setTab] = useState<Tab>('assess');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { api.meta().then(setMeta).catch((e) => setError(String(e.message ?? e))); }, []);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">System X <span>CMAS video assessment</span></div>
        <nav>
          <button className={tab === 'assess' ? 'active' : ''} onClick={() => setTab('assess')}>Assessments</button>
          <button className={tab === 'exemplars' ? 'active' : ''} onClick={() => setTab('exemplars')}>Exemplar library</button>
          <button className={tab === 'animations' ? 'active' : ''} onClick={() => setTab('animations')}>Animation library</button>
        </nav>
      </header>
      <main>
        {error && <div className="error">Cannot reach the server: {error}</div>}
        {meta && tab === 'assess' && <AssessmentsView meta={meta} />}
        {meta && tab === 'exemplars' && <TrainingLibrary meta={meta} />}
        {meta && tab === 'animations' && <AnimationLibrary meta={meta} />}
      </main>
    </div>
  );
}
