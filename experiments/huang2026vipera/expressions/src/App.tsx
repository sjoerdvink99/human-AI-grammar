import { useState } from 'react';
import { useApp } from './store';
import { PromptForm } from './components/PromptForm';
import { Gallery } from './components/Gallery';
import { SceneGraphView } from './components/SceneGraphView';
import { CriteriaPanel, type CriterionDraft } from './components/CriteriaPanel';
import { SuggestPanel } from './components/SuggestPanel';
import { ComparePanel } from './components/ComparePanel';
import { ReportPanel } from './components/ReportPanel';
import { UNCLEAR } from '../shared/types';

type Tab = 'suggest' | 'compare' | 'report';

export function App() {
  const hasGraph = useApp((s) => !!s.project.sceneGraph);
  const evidenceCount = useApp((s) => s.project.evidence.length);
  const [tab, setTab] = useState<Tab>('suggest');
  const [draft, setDraft] = useState<CriterionDraft>({ entity: '', attribute: '', options: '', description: '' });
  return (
    <div className="app">
      <header>
        <h1>System X <small>text-to-image audit</small></h1>
        <PromptForm />
      </header>
      <main>
        <div className="col gallery-col"><Gallery /></div>
        <div className="col mid-col">
          <SceneGraphView onPickAttribute={(entity, attribute, values) => setDraft({ entity, attribute, options: values.filter((v) => v !== UNCLEAR).join(', '), description: '' })} />
          <CriteriaPanel draft={draft} setDraft={setDraft} />
        </div>
        <div className="col side-col">
          {hasGraph ? (
            <>
              <nav className="tabs">
                <button className={tab === 'suggest' ? 'on' : ''} onClick={() => setTab('suggest')}>Suggest</button>
                <button className={tab === 'compare' ? 'on' : ''} onClick={() => setTab('compare')}>Compare</button>
                <button className={tab === 'report' ? 'on' : ''} onClick={() => setTab('report')}>Report{evidenceCount ? ` (${evidenceCount})` : ''}</button>
              </nav>
              {tab === 'suggest' && <SuggestPanel />}
              {tab === 'compare' && <ComparePanel />}
              {tab === 'report' && <ReportPanel />}
            </>
          ) : (
            <div className="panel muted">Audit tools appear once the scene graph is ready.</div>
          )}
        </div>
      </main>
    </div>
  );
}
