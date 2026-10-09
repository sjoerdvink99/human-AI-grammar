// The working image r3 (main artifact) with its version history and the edit flows that act on it (P3, P4, P8).

import { VisualImg, visualSrc } from '../components/VisualImg.tsx';
import { useApp } from '../state.tsx';
import { ReferenceEdit } from './ReferenceEdit.tsx';
import { RegionalEdit } from './RegionalEdit.tsx';
import { BlendEdit } from './BlendEdit.tsx';

export type Tab = 'view' | 'reference' | 'regions' | 'blend';

export function WorkingPanel({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const { state, update } = useApp();
  const w = state.working;
  return (
    <section className="panel working">
      <h2>Working image</h2>
      <div className="seg tabs">
        <button className={tab === 'view' ? 'on' : ''} onClick={() => setTab('view')}>View</button>
        <button className={tab === 'reference' ? 'on' : ''} onClick={() => setTab('reference')} disabled={!w}>
          <span className="tag">P3</span> Edit with reference
        </button>
        <button className={tab === 'regions' ? 'on' : ''} onClick={() => setTab('regions')} disabled={!w}>
          <span className="tag">P4</span> Edit regions
        </button>
        <button className={tab === 'blend' ? 'on' : ''} onClick={() => setTab('blend')} disabled={!w}>
          <span className="tag">P8</span> Blend in image
        </button>
      </div>
      {!w && <p className="hint big">Generate from a prompt and pick a candidate, or click an image node in the exploration graph.</p>}
      {w && tab === 'view' && (
        <div className="center">
          <VisualImg visual={w} size={480} className="frame" />
          <div className="row">
            <span className="muted">Prompt: {state.prompt || '—'}</span>
            <a
              className="small"
              download={w.kind === 'svg' ? 'working-image.svg' : 'working-image'}
              href={visualSrc(w)}
            >
              Download
            </a>
          </div>
        </div>
      )}
      {w && tab === 'reference' && <ReferenceEdit />}
      {w && tab === 'regions' && <RegionalEdit />}
      {w && tab === 'blend' && <BlendEdit />}
      {state.workingHistory.length > 0 && (
        <div className="versions">
          <h3>Versions of the working image</h3>
          <div className="strip">
            {state.workingHistory.map((v, i) => (
              <button
                key={i}
                className={`thumb ${v.visual.id === w?.id ? 'chosen' : ''}`}
                title={`v${i + 1}: ${v.source} — click to revert`}
                onClick={() => update((s) => ({ ...s, working: v.visual }))}
              >
                <VisualImg visual={v.visual} size={64} />
                <span>v{i + 1}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
