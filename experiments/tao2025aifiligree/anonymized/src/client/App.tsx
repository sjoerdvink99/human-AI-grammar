import { useState } from 'react';
import type { ImageArtifact } from '../shared/types';
import { EditView, type Version } from './views/EditView';
import { GenerateView } from './views/GenerateView';
import { ReferenceView } from './views/ReferenceView';

type Mode = 'generate' | 'reference' | 'edit';

export function App() {
  const [mode, setMode] = useState<Mode>('generate');
  const [chosen, setChosen] = useState<ImageArtifact | null>(null); // r4
  const [reference, setReference] = useState<ImageArtifact | null>(null); // r5
  const [resultHistory, setResultHistory] = useState<Version[]>([]); // r8 versions
  const [current, setCurrent] = useState(0);

  const result = resultHistory[current]?.image ?? null; // r8 (current version)

  return (
    <div className="app">
      <header>
        <h1>System X <small>image studio</small></h1>
        <nav>
          {(
            [
              ['generate', '① Generate'],
              ['reference', '② Reference'],
              ['edit', '③ Edit region'],
            ] as const
          ).map(([m, label]) => (
            <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}
              disabled={m === 'edit' && resultHistory.length === 0}>
              {label}
            </button>
          ))}
        </nav>
      </header>
      <main>
        {/* views stay mounted so their inputs survive tab switches */}
        <div hidden={mode !== 'generate'}>
          <GenerateView
            chosen={chosen}
            onChoose={setChosen}
            onUseAsReference={(img) => {
              setReference(img);
              setMode('reference');
            }}
          />
        </div>
        <div hidden={mode !== 'reference'}>
          <ReferenceView
            reference={reference}
            setReference={setReference}
            result={result}
            onResult={(img) => {
              // a new generation starts a new edit lineage
              setResultHistory([{ image: img, note: 'generated from reference' }]);
              setCurrent(0);
            }}
            onEdit={() => setMode('edit')}
          />
        </div>
        <div hidden={mode !== 'edit'}>
          <EditView
            history={resultHistory}
            current={current}
            setCurrent={setCurrent}
            onEdited={(img, note) => {
              setResultHistory((h) => [...h, { image: img, note }]);
              setCurrent(resultHistory.length);
            }}
          />
        </div>
      </main>
    </div>
  );
}
