/** Inspector for the selected image: image-derived modifiers (process 8) and cluster modifiers (process 14). */
import { CLUSTER_COLORS, type State } from '../store';
import type { Actions } from '../App';

interface Props {
  state: State;
  actions: Actions;
}

function Chips({ items, onPick, disabled }: { items: string[]; onPick: (m: string) => void; disabled: boolean }) {
  if (!items.length) return <div className="small muted">none</div>;
  return (
    <div className="chips">
      {items.map((m) => (
        <button key={m} className="chip" disabled={disabled} onClick={() => onPick(m)} title="Integrate into the prompt">
          + {m}
        </button>
      ))}
    </div>
  );
}

export function Inspector({ state, actions }: Props) {
  const img = state.images.find((i) => i.id === state.inspectedImage);
  if (!img)
    return (
      <section className="inspector">
        <h2>Inspector</h2>
        <div className="small muted">Click an image on the canvas to inspect it and get modifiers derived from it.</div>
      </section>
    );

  const mods = state.imageModifiers[img.id];
  const loading = state.busy[`mods:${img.id}`];
  const inPrompt = (m: string) => state.imagePrompt.toLowerCase().includes(m.toLowerCase().replace(/^by /, ''));
  // image_modifiers: matched keywords not yet in the current prompt (recomputed as the prompt changes)
  const imageModifiers = mods ? mods.matchedKeywords.filter((m) => !inPrompt(m)) : [];

  const cluster = state.clusterMemberships?.[img.id];
  const cm = state.clusterModifiers;
  // tool_1 extract: modifiers of the inspected image's cluster
  const clusterMods = cm?.clusterModifierSets.find((c) => c.cluster === cluster)?.modifiers.map((m) => m.modifier) ?? [];
  const uniqueMods = cm?.uniqueClusterModifierSets.find((c) => c.cluster === cluster)?.modifiers.map((m) => m.modifier) ?? [];
  const busy = !!state.busy.integrate;

  return (
    <section className="inspector">
      <h2>
        Inspector
        <button className="link small right-btn" onClick={() => actions.dispatch({ type: 'inspect', id: null })}>
          close
        </button>
      </h2>
      <img className="preview" src={img.url} alt={img.prompt} style={{ borderColor: cluster !== undefined ? CLUSTER_COLORS[cluster % CLUSTER_COLORS.length] : undefined }} />
      <div className="small">
        <b>Prompt:</b> {img.prompt}
      </div>
      {img.negativePrompt && (
        <div className="small muted">
          <b>Negative:</b> {img.negativePrompt}
        </div>
      )}
      <div className="small muted">
        seed {img.seed} · {img.settings.aspect} · variation {img.settings.variation}
      </div>

      <h3>Image modifiers</h3>
      {loading && <div className="small muted">Captioning and matching keywords…</div>}
      {mods && (
        <>
          <div className="caption small">“{mods.caption}”</div>
          <Chips items={imageModifiers} onPick={actions.integrate} disabled={busy} />
        </>
      )}

      {cluster !== undefined && (
        <>
          <h3>
            Cluster <span className="dot" style={{ background: CLUSTER_COLORS[cluster % CLUSTER_COLORS.length] }} /> modifiers
          </h3>
          {!cm ? (
            <div className="small muted">Use “Extract cluster modifiers” in the canvas toolbar.</div>
          ) : (
            <>
              <div className="small muted">Common in this cluster</div>
              <Chips items={clusterMods.filter((m) => !inPrompt(m))} onPick={actions.integrate} disabled={busy} />
              <div className="small muted">Unique to this cluster</div>
              <Chips items={uniqueMods.filter((m) => !inPrompt(m))} onPick={actions.integrate} disabled={busy} />
            </>
          )}
        </>
      )}
    </section>
  );
}
