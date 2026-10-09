// Process 1 (Construct financial narrative) and process 2 (Correct narrative script).
import { post } from '../api';
import { useProject, useTask } from '../store';
import { FINANCIAL_ATTRIBUTES, type AttributeLabel, type FinancialAttribute, type KnowledgeMatch, type NarrativeSection, type Script, type ScriptClip, type SemanticChunk } from '../../../shared/types';
import { Busy, ErrorBox } from './common';
import { SAMPLE_NEWS } from '../samples';

export function NarrativeView() {
  const { project, update } = useProject();
  const { busy, error, run } = useTask();
  const { fragments, chunks, matches, labels, sections, script, scriptOriginal } = project;
  const edited = JSON.stringify(script) !== JSON.stringify(scriptOriginal);

  async function construct() {
    const src = fragments.map((f) => f.trim()).filter(Boolean);
    if (!src.length) return;
    await run('model_1 decompose — splitting news into event chunks…', async (step) => {
      update(() => ({ chunks: [], matches: [], labels: [], sections: [], script: null, scriptOriginal: null }));
      // [model_1 decompose]
      const { chunks } = await post<{ chunks: SemanticChunk[] }>('/api/narrative/decompose', { fragments: src });
      update(() => ({ chunks }));
      // [tool_1 match]
      step('tool_1 match — retrieving attribute definitions…');
      const { matches } = await post<{ matches: KnowledgeMatch[] }>('/api/narrative/match', { chunks });
      update(() => ({ matches }));
      // [model_1 assign]
      step('model_1 assign — tagging chunks with financial attributes…');
      const { labels } = await post<{ labels: AttributeLabel[] }>('/api/narrative/assign', { chunks, matches });
      update(() => ({ labels }));
      // [model_1 compose]~ sections
      step('model_1 compose — synthesizing attribute-focused sections…');
      const { sections } = await post<{ sections: NarrativeSection[] }>('/api/narrative/sections', { chunks, labels });
      update(() => ({ sections }));
      // [model_1 compose]~ script
      step('model_1 compose — writing the inverted-pyramid script…');
      const { script } = await post<{ script: Script }>('/api/narrative/script', { sections, fragments: src });
      update(() => ({ script, scriptOriginal: script }));
    });
  }

  // [human modify] script_1 -> script_2
  const editClip = (id: string, patch: Partial<ScriptClip>) =>
    update((p) => ({ script: p.script && { ...p.script, clips: p.script.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)) } }));
  const moveClip = (i: number, d: number) =>
    update((p) => {
      if (!p.script) return {};
      const clips = [...p.script.clips];
      const j = i + d;
      if (j < 0 || j >= clips.length) return {};
      [clips[i], clips[j]] = [clips[j], clips[i]];
      return { script: { ...p.script, clips } };
    });
  const insertClip = (i: number) =>
    update((p) => {
      if (!p.script) return {};
      const used = new Set(p.script.clips.map((c) => c.id));
      let n = p.script.clips.length + 1;
      while (used.has(`clip${n}`)) n++;
      const clips = [...p.script.clips];
      clips.splice(i + 1, 0, { id: `clip${n}`, attribute: 'non-financial', heading: 'New section', caption: '', narration: '' });
      return { script: { ...p.script, clips } };
    });
  const removeClip = (id: string) => update((p) => ({ script: p.script && { ...p.script, clips: p.script.clips.filter((c) => c.id !== id) } }));

  return (
    <div className="view">
      <section className="panel">
        <h2>Source fragments <small>source_fragments</small></h2>
        <p className="hint">Paste fragmented financial news about one company. Each box is one fragment.</p>
        {fragments.map((f, i) => (
          <div key={i} className="fragment">
            <textarea value={f} rows={4} placeholder="Paste a news fragment…" onChange={(e) => update((p) => ({ fragments: p.fragments.map((x, j) => (j === i ? e.target.value : x)) }))} />
            <button className="ghost" onClick={() => update((p) => ({ fragments: p.fragments.filter((_, j) => j !== i) }))} disabled={fragments.length < 2}>✕</button>
          </div>
        ))}
        <div className="row">
          <button className="ghost" onClick={() => update((p) => ({ fragments: [...p.fragments, ''] }))}>+ Fragment</button>
          <button className="ghost" onClick={() => update(() => ({ fragments: SAMPLE_NEWS }))}>Load sample news</button>
          <span className="spacer" />
          <button className="primary" disabled={!!busy || !fragments.some((f) => f.trim())} onClick={construct}>
            {script ? 'Rebuild narrative' : 'Construct narrative'}
          </button>
        </div>
        {busy && <Busy label={busy} />}
        <ErrorBox error={error} />
      </section>

      {chunks.length > 0 && (
        <section className="panel">
          <h2>Chunks, retrieved knowledge and attributes <small>semantic_chunks · knowledge_matches · attribute_labels</small></h2>
          <table className="grid">
            <thead><tr><th>#</th><th>Chunk</th><th>Retrieved (tool_1)</th><th>Attribute (model_1)</th></tr></thead>
            <tbody>
              {chunks.map((c) => {
                const m = matches.find((x) => x.chunkId === c.id);
                const l = labels.find((x) => x.chunkId === c.id);
                return (
                  <tr key={c.id} className={l?.attribute === 'non-financial' ? 'muted' : ''}>
                    <td>{c.id}</td>
                    <td><b>{c.event}</b><br />{c.text}</td>
                    <td>{m?.entries.map((e) => <div key={e.id} className="tag-line">{e.name} <span className="score">{e.score.toFixed(2)}</span></div>) ?? '…'}</td>
                    <td>{l ? <span className={`tag attr-${l.attribute}`}>{l.attribute}</span> : '…'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {sections.length > 0 && (
        <section className="panel">
          <h2>Story sections <small>narrative_sections</small></h2>
          <div className="cards">
            {sections.map((s) => (
              <div key={s.attribute} className="card"><span className={`tag attr-${s.attribute}`}>{s.attribute}</span><p>{s.text}</p></div>
            ))}
          </div>
        </section>
      )}

      {script && (
        <section className="panel">
          <h2>Script <small>script — editable (process 2)</small></h2>
          <div className="row">
            <label className="grow">Title <input value={script.title} onChange={(e) => update((p) => ({ script: p.script && { ...p.script, title: e.target.value } }))} /></label>
            <label>Company <input value={script.company} onChange={(e) => update((p) => ({ script: p.script && { ...p.script, company: e.target.value } }))} /></label>
            <label>Ticker <input value={script.ticker} size={6} onChange={(e) => update((p) => ({ script: p.script && { ...p.script, ticker: e.target.value.toUpperCase() } }))} /></label>
          </div>
          <ol className="script">
            {script.clips.map((c, i) => (
              <li key={c.id} className="script-clip">
                <div className="row">
                  <input className="grow heading-input" value={c.heading} onChange={(e) => editClip(c.id, { heading: e.target.value })} />
                  <select value={c.attribute} onChange={(e) => editClip(c.id, { attribute: e.target.value as FinancialAttribute })}>
                    {FINANCIAL_ATTRIBUTES.map((a) => <option key={a}>{a}</option>)}
                  </select>
                  <button className="ghost" title="Move up" onClick={() => moveClip(i, -1)}>↑</button>
                  <button className="ghost" title="Move down" onClick={() => moveClip(i, 1)}>↓</button>
                  <button className="ghost" title="Insert section after" onClick={() => insertClip(i)}>＋</button>
                  <button className="ghost" title="Delete" onClick={() => removeClip(c.id)}>✕</button>
                </div>
                <label>Caption <input value={c.caption} onChange={(e) => editClip(c.id, { caption: e.target.value })} /></label>
                <label>Narration <textarea rows={2} value={c.narration} onChange={(e) => editClip(c.id, { narration: e.target.value })} /></label>
              </li>
            ))}
          </ol>
          <div className="row">
            <span className="hint">{edited ? 'Edited (script_2). The generated version (script_1) is kept.' : 'Generated script (script_1).'}</span>
            <span className="spacer" />
            <button className="ghost" disabled={!edited} onClick={() => update((p) => ({ script: p.scriptOriginal }))}>Revert to generated</button>
          </div>
        </section>
      )}
    </div>
  );
}
