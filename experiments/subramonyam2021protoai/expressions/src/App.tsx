import { useEffect, useState } from 'react';
import type { CatalogModel, InputMapping, Instance, ModelData, Prototype, Round, Table } from './types';
import { resetAll, usePersistent } from './state';
import { EMPTY_PROTOTYPE, SAMPLE_DESIRED, SAMPLE_PERSONAS } from './sample';
import { fetchCatalog } from './api';
import { DataView } from './views/DataView';
import { ModelView } from './views/ModelView';
import { DesignView } from './views/DesignView';
import { TestView, emptyDraft, type RoundDraft } from './views/TestView';

type Tab = 'data' | 'model' | 'design' | 'test';

export function App() {
  const [tab, setTab] = usePersistent<Tab>('tab', 'data');
  const [catalog, setCatalog] = useState<CatalogModel[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  // Representations of the design, named after their identifiers.
  const [persona, setPersona] = usePersistent<Table>('persona_data', SAMPLE_PERSONAS);
  const [desired, setDesired] = usePersistent<Table>('desired_outputs', SAMPLE_DESIRED);
  const [modelChoice, setModelChoice] = usePersistent<string | null>('model_choice', null);
  const [mapping, setMapping] = usePersistent<InputMapping>('input_mapping', {});
  const [modelData, setModelData] = usePersistent<ModelData | null>('model_data', null);
  const [instance, setInstance] = usePersistent<Instance>('instance', null);
  const [prototype, setPrototype] = usePersistent<Prototype>('prototype', EMPTY_PROTOTYPE);
  const [draft, setDraft] = usePersistent<RoundDraft>('round_draft', emptyDraft());
  const [rounds, setRounds] = usePersistent<Round[]>('rounds', []);

  useEffect(() => {
    fetchCatalog().then(setCatalog).catch((e) => setCatalogError(`Could not load the model catalog: ${e.message}. Is the server running?`));
  }, []);

  const chooseModel = (id: string) => {
    setModelChoice(id);
    const m = catalog.find((x) => x.id === id);
    if (!m) return;
    // Suggest a mapping by matching slot names to persona columns; the designer can change it.
    const guess: InputMapping = {};
    const cols = persona.columns.filter((c) => c !== 'id');
    const hints: Record<string, string[]> = { text: ['review', 'text', 'message'], message: ['message', 'text'], profile: ['profile', 'bio'], interests: ['interests'] };
    for (const i of m.inputs) guess[i.slot] = mapping[i.slot] && cols.includes(mapping[i.slot]) ? mapping[i.slot] : (hints[i.slot] ?? [i.slot]).find((h) => cols.includes(h)) ?? '';
    setMapping(guess);
  };

  const status = {
    data: `${persona.rows.length} personas`,
    model: modelData ? `v${modelData.version}` : '—',
    design: `${prototype.components.length} comps`,
    test: rounds.length ? `${rounds.length} rounds` : '—',
  };

  return (
    <div className="app">
      <nav className="top">
        <div className="brand">System X <span className="muted">prototype AI experiences with real model output</span></div>
        <div className="tabs">
          {(['data', 'model', 'design', 'test'] as Tab[]).map((t, i) => (
            <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
              <span className="n">{i + 1}</span> {t[0].toUpperCase() + t.slice(1)} <span className="st">{status[t]}</span>
            </button>
          ))}
        </div>
        <button className="link" onClick={() => confirm('Clear all data and start over?') && resetAll()}>Reset</button>
      </nav>
      <main>
        {tab === 'data' && <DataView persona={persona} setPersona={setPersona} desired={desired} setDesired={setDesired} catalog={catalog} />}
        {tab === 'model' && (
          <ModelView catalog={catalog} catalogError={catalogError} persona={persona} modelChoice={modelChoice} setModelChoice={chooseModel}
            mapping={mapping} setMapping={setMapping} modelData={modelData} setModelData={setModelData}
            onNewModelData={() => { setRounds([]); setDraft(emptyDraft()); setInstance(null); }} />
        )}
        {tab === 'design' && <DesignView modelData={modelData} instance={instance} setInstance={setInstance} prototype={prototype} setPrototype={setPrototype} />}
        {tab === 'test' && (
          <TestView modelData={modelData} setModelData={setModelData} prototype={prototype} setPrototype={setPrototype} desired={desired}
            draft={draft} setDraft={setDraft} rounds={rounds} setRounds={setRounds} />
        )}
      </main>
    </div>
  );
}
