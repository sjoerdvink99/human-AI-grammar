import { useState } from 'react';
import { usePage, useStore, resetAll } from '../store.ts';
import { localTagsOf } from '../pipeline.ts';
import { runExpand } from '../processes.ts';
import { RELATION_COLORS } from '../provenance.ts';

export function SidePanel() {
  const page = usePage();
  const s = useStore();
  const [draft, setDraft] = useState('');
  const local = localTagsOf(page.items);

  const add = () => {
    const parts = draft.split(',').map((t) => t.trim()).filter(Boolean);
    parts.forEach((t) => s.addGlobalTag(t));
    setDraft('');
  };

  return (
    <aside className="sidepanel">
      <section>
        <h3>Global tags</h3>
        <p className="muted">Ideas, styles or constraints for the whole canvas.</p>
        <div className="chips">
          {page.globalTags.map((g) => (
            <span key={g.id} className="chip global">
              {g.text}
              <button onClick={() => s.removeGlobalTag(g.id)} title="Remove">
                ×
              </button>
            </span>
          ))}
        </div>
        <div className="row">
          <input
            value={draft}
            placeholder="e.g. organic, minimal lamp"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
          />
          <button onClick={add}>Add</button>
        </div>
      </section>

      <section>
        <h3>Local tags</h3>
        {local.length === 0 ? (
          <p className="muted">Use the # tool to place tags on the canvas.</p>
        ) : (
          <div className="chips">
            {local.map((t) => (
              <span
                key={t.id}
                className="chip"
                onClick={() => s.setSelection([t.id])}
                style={{ cursor: 'pointer' }}
                title="Select on canvas"
              >
                #{t.text}
              </span>
            ))}
          </div>
        )}
      </section>

      <section>
        <h3>Augmented intent</h3>
        <p className="muted">The language model elaborates your tags into a richer prompt.</p>
        <button
          disabled={!page.globalTags.length && !local.length}
          onClick={() => runExpand()}
          title="Process 13 — model_2 expand"
        >
          ✦ Elaborate intent
        </button>
        {s.augmentedPrompt && (
          <>
            <textarea className="augmented" value={s.augmentedPrompt} onChange={(e) => s.set('augmentedPrompt', e.target.value)} rows={5} />
            <label className="check">
              <input type="checkbox" checked={s.useAugmented} onChange={(e) => s.set('useAugmented', e.target.checked)} />
              Add to semantic, transform, stamp and lens prompts
            </label>
          </>
        )}
      </section>

      <section>
        <h3>Provenance</h3>
        <label className="check">
          <input type="checkbox" checked={s.provenanceOn} onChange={(e) => s.set('provenanceOn', e.target.checked)} />
          Show provenance on hover
        </label>
        <div className="legend">
          {Object.entries(RELATION_COLORS).map(([k, c]) => (
            <span key={k}>
              <i style={{ background: c }} /> {k}
            </span>
          ))}
        </div>
      </section>

      <section className="activity">
        <h3>Activity</h3>
        {s.activities.length === 0 && <p className="muted">Generations appear here.</p>}
        {s.activities.map((a) => (
          <details key={a.id} className={`act act-${a.status}`}>
            <summary>
              {a.status === 'running' ? <span className="spinner small" /> : a.status === 'done' ? '✓' : '⚠'} {a.label}
            </summary>
            {a.detail && <pre>{a.detail}</pre>}
            {a.error && <pre className="err">{a.error}</pre>}
          </details>
        ))}
      </section>

      <section>
        <button className="danger subtle" onClick={() => confirm('Clear all pages and history?') && resetAll()}>
          Reset workspace
        </button>
      </section>
    </aside>
  );
}
