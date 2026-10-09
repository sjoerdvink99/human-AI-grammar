import { useEffect, useState } from 'react';
import type { Project } from '../shared/types';
import { api } from './api';
import Process1Plan from './components/Process1Plan';
import Process2Author from './components/Process2Author';
import Process3Review from './components/Process3Review';
import Process4Compile from './components/Process4Compile';
import Process5Simulate from './components/Process5Simulate';

export interface StepProps {
  project: Project;
  setProject: (p: Project) => void;
  goTo: (tab: number) => void;
}

const TABS = [
  { n: 1, title: 'Plan', ready: (p: Project) => true },
  { n: 2, title: 'Place clips', ready: (p: Project) => !!p.r2 },
  { n: 3, title: 'Review labels', ready: (p: Project) => !!p.r10_1 },
  { n: 4, title: 'Compile tour', ready: (p: Project) => !!p.r10_2 },
  { n: 5, title: 'Simulate', ready: (p: Project) => !!p.r13 },
];

export default function App() {
  const [project, setProject] = useState<Project | null>(null);
  const [tab, setTab] = useState(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api('state')
      .then((p) => {
        setProject(p);
        setTab(p.r13 ? 5 : p.r10_2 ? 4 : p.r10_1 ? 3 : p.r2 ? 2 : 1);
      })
      .catch((e) => setError(String(e.message ?? e)));
  }, []);

  if (error) return <div className="fatal">Cannot reach the server: {error}. Start it with <code>npm run dev</code>.</div>;
  if (!project) return <div className="fatal">Loading…</div>;

  const props: StepProps = { project, setProject, goTo: setTab };
  return (
    <div className="app">
      <header>
        <h1>Audio Tour Studio</h1>
        <nav>
          {TABS.map((t) => (
            <button key={t.n} className={tab === t.n ? 'tab active' : 'tab'} disabled={!t.ready(project)} onClick={() => setTab(t.n)}>
              <span className="num">{t.n}</span> {t.title}
            </button>
          ))}
        </nav>
        <button
          className="ghost"
          onClick={async () => {
            if (!confirm('Discard the whole project?')) return;
            setProject(await api('reset', {}));
            setTab(1);
          }}
        >
          Reset
        </button>
      </header>
      <main>
        {tab === 1 && <Process1Plan {...props} />}
        {tab === 2 && <Process2Author {...props} />}
        {tab === 3 && <Process3Review {...props} />}
        {tab === 4 && <Process4Compile {...props} />}
        {tab === 5 && <Process5Simulate {...props} />}
      </main>
    </div>
  );
}
