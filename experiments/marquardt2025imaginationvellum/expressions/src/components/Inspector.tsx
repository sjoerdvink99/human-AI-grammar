import { useState } from 'react';
import { commit, regenerate, revertVersion, setState, updateBoard, useStore } from '../store.ts';
import { analyzeSketch, expandTags } from '../actions.ts';
import { svgDataUri } from '../svgutil.ts';
import { ProvenanceGraph } from './ProvenanceGraph.tsx';
import { deleteSelection } from './BoardView.tsx';

export function Inspector() {
  return (
    <aside className="inspector">
      <TagPanel />
      <PartsPanel />
      <SelectionPanel />
    </aside>
  );
}

// P1 human specify (global_tags*), local_tags* overview, P13 model_2 expand
function TagPanel() {
  const globalTags = useStore((s) => s.board.globalTags);
  const localTags = useStore((s) => s.board.localTags);
  const augmentedPrompt = useStore((s) => s.augmentedPrompt);
  const expanding = useStore((s) => s.expanding);
  const [draft, setDraft] = useState('');

  const add = () => {
    const parts = draft.split(',').map((t) => t.trim()).filter(Boolean).filter((t) => !globalTags.includes(t));
    if (!parts.length) return;
    updateBoard((b) => ({ ...b, globalTags: [...b.globalTags, ...parts] }));
    commit('add global tag');
    setDraft('');
  };
  const remove = (t: string) => {
    updateBoard((b) => ({ ...b, globalTags: b.globalTags.filter((x) => x !== t) }));
    commit('remove global tag');
  };

  return (
    <section>
      <h3>Global tags</h3>
      <p className="muted small">Concepts that apply to the whole canvas.</p>
      <div className="chips">
        {globalTags.map((t) => (
          <span key={t} className="chip tag-global">{t}<button className="x" onClick={() => remove(t)} aria-label={`remove ${t}`}>×</button></span>
        ))}
      </div>
      <div className="row">
        <input value={draft} placeholder="e.g. forest, night" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button onClick={add}>Add</button>
      </div>
      <h3>Local tags <span className="muted small">({localTags.length})</span></h3>
      {localTags.length ? (
        <div className="chips">{localTags.map((t) => <span key={t.id} className="chip tag-local">{t.text}</span>)}</div>
      ) : <p className="muted small">Use the Local tag tool to pin concepts on the canvas.</p>}

      <div className="row">
        <button onClick={expandTags} disabled={expanding || (!globalTags.length && !localTags.length)}>
          {expanding ? 'Expanding…' : 'Expand tags into prompt'}
        </button>
      </div>
      {augmentedPrompt && (
        <div className="augmented">
          <div className="small muted">augmented prompt (model_2)</div>
          <p>{augmentedPrompt}</p>
          <button className="link" onClick={() => setState({ augmentedPrompt: null })}>clear</button>
        </div>
      )}
    </section>
  );
}

// P9 source_parts* → open composer
function PartsPanel() {
  const parts = useStore((s) => s.parts);
  const tool = useStore((s) => s.tool);
  if (!parts.length && tool !== 'remix') return null;
  return (
    <section>
      <h3>Remix parts <span className="muted small">({parts.length})</span></h3>
      {!parts.length && <p className="muted small">Drag rectangles over parts of sketches to collect them.</p>}
      {parts.length > 0 && (
        <div className="row">
          <button className="primary" onClick={() => setState({ composerOpen: true })}>Compose collage…</button>
          <button onClick={() => setState({ parts: [] })}>Clear</button>
        </div>
      )}
    </section>
  );
}

function SelectionPanel() {
  const selection = useStore((s) => s.selection);
  const sketches = useStore((s) => s.board.sketches);
  const svgs = useStore((s) => s.svgs);
  const selected = sketches.filter((s) => selection.includes(s.id));

  if (!selection.length) {
    return <section><h3>Selection</h3><p className="muted small">Select a sketch to see its provenance, versions and actions.</p></section>;
  }
  if (selected.length !== 1) {
    return (
      <section>
        <h3>Selection</h3>
        <p className="small">{selection.length} items selected{selected.length ? ` (${selected.length} sketches)` : ''}.</p>
        <button onClick={deleteSelection}>Delete</button>
      </section>
    );
  }
  const s = selected[0];
  const isGenerated = s.provenance.kind === 'region' || s.provenance.kind === 'redraw';
  return (
    <section>
      <h3>{s.provenance.process}</h3>
      {s.svgId && svgs[s.svgId] && <img className="preview" src={svgDataUri(svgs[s.svgId])} alt="selected sketch" />}
      {s.error && <p className="error small">{s.error}</p>}
      <ul className="inputs small">{s.provenance.inputs.map((i, k) => <li key={k}>{i}</li>)}</ul>
      <div className="row wrap">
        <button onClick={() => regenerate(s.id)} disabled={s.pending}>{s.error ? 'Retry' : 'Regenerate'}</button>
        {isGenerated && s.svgId && <button onClick={() => setState({ redrawTarget: s.id })} disabled={s.pending}>Edit & redraw…</button>}
        {isGenerated && s.svgId && <button onClick={() => analyzeSketch(s.id)} disabled={s.pending}>Analyze</button>}
        <button onClick={deleteSelection}>Delete</button>
      </div>
      {s.analysis && (
        <div className="analysis">
          <div className="small muted">sketch analysis (model_3)</div>
          <p>{s.analysis}</p>
        </div>
      )}
      {s.versions.length > 0 && (
        <>
          <h4>Earlier versions</h4>
          <div className="versions">
            {s.versions.map((v) => svgs[v] && (
              <button key={v} title="restore this version" onClick={() => revertVersion(s.id, v)}>
                <img src={svgDataUri(svgs[v])} alt="earlier version" />
              </button>
            ))}
          </div>
        </>
      )}
      <h4>Provenance</h4>
      <ProvenanceGraph focusId={s.id} />
    </section>
  );
}
