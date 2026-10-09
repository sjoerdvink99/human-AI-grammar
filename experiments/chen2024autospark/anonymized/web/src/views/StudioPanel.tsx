// Right panel: r16 recipe (P3 human modify), P4 prompt composition, generation and selection.
import type { GenerationRound } from '../../../shared/types';
import { ASPECTS } from '../../../shared/types';
import { post } from '../api';
import { addImages } from '../mindmap';
import { useStore } from '../store';

export function StudioPanel() {
  const { ws, update, run, busy, setAttribution } = useStore();
  if (!ws) return null;
  const rootId = ws.mindMap.nodes.find((n) => n.kind === 'brief')?.id;
  const onMap = new Set(ws.mindMap.nodes.filter((n) => n.source === 'generated').map((n) => n.image));

  // P4 model_3 compose: r16 + r6 → r17
  const composePrompt = async () => {
    const ideas = ws.mindMap.nodes.filter((n) => n.kind === 'idea').map((n) => n.text).slice(0, 25);
    const r = await run('model_3 compose', 'Writing an image prompt from your recipe…', () => post<{ prompt: string }>('/api/p4/compose-prompt', { recipe: ws.recipe, brief: ws.brief, ideas }));
    if (r) update((w) => ({ ...w, promptDraft: r.prompt, prompt: r.prompt }));
  };

  // P4 / P7 model_5 generate: r18 → r19 (a new round; earlier rounds are kept)
  const generate = async (prompt: string) => {
    const r = await run('model_5 generate', 'Generating 3 candidate images…', () => post<{ images: string[]; failed: number }>('/api/generate', { prompt, n: 3 }));
    if (!r) return;
    const round: GenerationRound = { id: `round-${Date.now()}`, prompt, images: r.images, createdAt: Date.now() };
    update((w) => ({ ...w, prompt, rounds: [round, ...w.rounds] }));
    if (r.failed) useStore.setState({ error: `model_5 generate: ${r.failed} of 3 candidates failed validation` });
  };

  // P4 human select (r20) → tool_2 compose (r6_5)
  const keep = (url: string, prompt: string) => {
    if (!rootId) return;
    update((w) => ({ ...w, mindMap: addImages(w.mindMap, rootId, [{ url, caption: prompt.slice(0, 40) + (prompt.length > 40 ? '…' : ''), source: 'generated' }]) }));
  };

  return (
    <aside className="studio">
      <section>
        <h3>Recipe <span className="muted small">r16 · design attributes</span></h3>
        {ws.recipe.length === 0 && <p className="muted small">Select attribute nodes in the map and click “Add to recipe”.</p>}
        {ws.recipe.map((a, i) => (
          <div className="recipe-row" key={i}>
            <select value={a.aspect} onChange={(e) => update((w) => ({ ...w, recipe: w.recipe.map((x, j) => (j === i ? { ...x, aspect: e.target.value as typeof a.aspect } : x)) }))}>
              {ASPECTS.map((x) => <option key={x}>{x}</option>)}
            </select>
            <input value={a.value} onChange={(e) => update((w) => ({ ...w, recipe: w.recipe.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) }))} />
            <button className="ghost" onClick={() => update((w) => ({ ...w, recipe: w.recipe.filter((_, j) => j !== i) }))}>×</button>
          </div>
        ))}
        <div className="row">
          <button onClick={() => update((w) => ({ ...w, recipe: [...w.recipe, { aspect: 'style', value: '' }] }))}>+ attribute</button>
          <button className="primary" disabled={!!busy || ws.recipe.filter((a) => a.value.trim()).length === 0} onClick={composePrompt}>Compose prompt</button>
        </div>
      </section>

      <section>
        <h3>Prompt <span className="muted small">r17 draft → r18 edited</span></h3>
        <textarea rows={5} value={ws.prompt} placeholder="Compose a prompt from the recipe, then edit it here." onChange={(e) => update((w) => ({ ...w, prompt: e.target.value }))} />
        <div className="row">
          {ws.promptDraft && ws.prompt !== ws.promptDraft && <button className="ghost" onClick={() => update((w) => ({ ...w, prompt: w.promptDraft }))}>Revert to model draft</button>}
          <span className="spacer" />
          <button className="primary" disabled={!!busy || !ws.prompt.trim()} onClick={() => generate(ws.prompt.trim())}>Generate</button>
        </div>
      </section>

      <section className="rounds">
        <h3>Generations <span className="muted small">r19 · newest first</span></h3>
        {ws.rounds.length === 0 && <p className="muted small">No images yet.</p>}
        {ws.rounds.map((r, idx) => (
          <div className="round" key={r.id}>
            <p className="small"><b>Round {ws.rounds.length - idx}</b> — {r.prompt}</p>
            <div className="cands">
              {r.images.map((u) => (
                <figure key={u} className="cand">
                  <img src={u} alt="generated candidate" />
                  <div className="cand-actions">
                    <button disabled={onMap.has(u)} onClick={() => keep(u, r.prompt)}>{onMap.has(u) ? 'On map' : 'Add to map'}</button>
                    <button onClick={() => setAttribution({ roundId: r.id, image: u })} title="Which parts of the image match a phrase of the prompt?">Inspect</button>
                  </div>
                </figure>
              ))}
            </div>
            <button className="ghost small" onClick={() => update((w) => ({ ...w, prompt: r.prompt }))}>Use this prompt</button>
          </div>
        ))}
      </section>
      <GenerateBridge generate={generate} />
    </aside>
  );
}

// Lets the attribution modal (P7) trigger model_5 generate with the re-edited prompt (r18_2).
export let generateFromAttribution: ((prompt: string) => Promise<void>) | null = null;
function GenerateBridge({ generate }: { generate: (p: string) => Promise<void> }) {
  generateFromAttribution = generate;
  return null;
}
