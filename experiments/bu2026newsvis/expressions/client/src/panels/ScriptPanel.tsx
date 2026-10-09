import { useEffect, useState } from 'react';
import { useApp, currentScript, DEFAULTS } from '../store.ts';
import { post, get } from '../api.ts';
import { useTask, Status, Step } from '../components/common.tsx';
import { ATTRIBUTE_LABELS, type KnowledgeEntry, type KnowledgeMatch, type AttributeLabel, type Script } from '../../../shared/types.ts';

const SAMPLE = [
  'The Federal Reserve raised its benchmark interest rate eleven times between March 2022 and July 2023, lifting the federal funds rate from near zero to a range of 5.25% to 5.5%, the highest level in 22 years.',
  'Consumer prices rose 9.1% year over year in June 2022, the fastest pace since 1981, driven by surging energy costs, supply chain disruptions and strong demand after the pandemic.',
  'By mid-2024 inflation had cooled to around 3%, and in September 2024 the Fed cut rates by half a percentage point, its first cut in four years. Officials signalled further gradual cuts but warned that sticky services inflation could slow the path.',
];

/** Process 1 (script generation) and Process 2 (human modify script). */
export function ScriptPanel() {
  const s = useApp();
  const script = currentScript(s);
  const { busy, error, run } = useTask();

  useEffect(() => {
    if (!s.financial_knowledge.length) get<KnowledgeEntry[]>('knowledge').then((k) => s.set({ financial_knowledge: k }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const generate = () => run('model_1 decompose', async () => {
    const fragments = s.source_fragments.filter((f) => f.trim());
    // Reset downstream state of process 1.
    s.set({ semantic_chunks: [], knowledge_matches: [], attribute_labels: [], narrative_sections: [] });
    const { semantic_chunks } = await post<{ semantic_chunks: string[] }>('decompose', { source_fragments: fragments });
    s.set({ semantic_chunks });
    const { knowledge_matches } = await post<{ knowledge_matches: KnowledgeMatch[] }>('match-knowledge', { semantic_chunks, financial_knowledge: s.financial_knowledge });
    s.set({ knowledge_matches });
    await runRest(semantic_chunks, knowledge_matches);
  });

  async function runRest(semantic_chunks: string[], knowledge_matches: KnowledgeMatch[]) {
    const { attribute_labels } = await post<{ attribute_labels: AttributeLabel[] }>('assign', { semantic_chunks, knowledge_matches });
    useApp.getState().set({ attribute_labels });
    const { narrative_sections } = await post<{ narrative_sections: string[] }>('compose-sections', { semantic_chunks, attribute_labels });
    useApp.getState().set({ narrative_sections });
    const { script } = await post<{ script: Script }>('compose-script', { narrative_sections });
    const st = useApp.getState();
    st.set({ script_versions: [...st.script_versions, script] });
  }

  const recompose = () => run('model_1 compose (script)', async () => {
    const { script } = await post<{ script: Script }>('compose-script', { narrative_sections: s.narrative_sections });
    s.set({ script_versions: [...s.script_versions, script] });
  });

  return (
    <div className="panel two-col">
      <section className="col">
        <h2>Source fragments</h2>
        <p className="hint">Paste news, reports or notes — one fragment per box.</p>
        {s.source_fragments.map((f, i) => (
          <div key={i} className="fragment">
            <textarea rows={4} value={f} placeholder={`Fragment ${i + 1}`} onChange={(e) => s.set({ source_fragments: s.source_fragments.map((x, j) => (j === i ? e.target.value : x)) })} />
            {s.source_fragments.length > 1 && <button className="icon" title="Remove" onClick={() => s.set({ source_fragments: s.source_fragments.filter((_, j) => j !== i) })}>✕</button>}
          </div>
        ))}
        <div className="row">
          <button onClick={() => s.set({ source_fragments: [...s.source_fragments, ''] })}>+ Fragment</button>
          <button onClick={() => s.set({ source_fragments: SAMPLE })}>Load sample</button>
        </div>
        <KnowledgeEditor />
        <div className="row">
          <button className="primary" disabled={!!busy || !s.source_fragments.some((f) => f.trim())} onClick={generate}>Generate script</button>
          <Step op="model_1 decompose → tool_1 match → model_1 assign → model_1 compose ×2" />
        </div>
        <Status busy={busy} error={error} />

        {s.semantic_chunks.length > 0 && (
          <details open>
            <summary>Semantic chunks, knowledge matches &amp; attribute labels ({s.semantic_chunks.length})</summary>
            <ol className="chunks">
              {s.semantic_chunks.map((c, i) => {
                const m = s.knowledge_matches.find((k) => k.chunkIndex === i);
                return (
                  <li key={i}>
                    {s.attribute_labels[i] && <span className={`label attr-${s.attribute_labels[i]}`}>{s.attribute_labels[i]}</span>} {c}
                    {m && m.entries.length > 0 && <div className="matches">{m.entries.map((e) => <span key={e.id} className="kmatch" title={e.text}>{e.term} <small>{e.score.toFixed(2)}</small></span>)}</div>}
                  </li>
                );
              })}
            </ol>
          </details>
        )}
        {s.narrative_sections.length > 0 && (
          <details>
            <summary>Narrative sections ({s.narrative_sections.length})</summary>
            {s.narrative_sections.map((n, i) => <p key={i} className="narrative">{n}</p>)}
            <button disabled={!!busy} onClick={recompose}>Recompose script from sections</button>
          </details>
        )}
      </section>
      <section className="col">
        {script ? <ScriptEditor /> : <div className="empty">The script appears here after generation.</div>}
      </section>
    </div>
  );
}

function KnowledgeEditor() {
  const s = useApp();
  const [term, setTerm] = useState('');
  const [text, setText] = useState('');
  return (
    <details className="knowledge">
      <summary>Financial knowledge ({s.financial_knowledge.length} entries)</summary>
      <ul>
        {s.financial_knowledge.map((k) => (
          <li key={k.id}><b>{k.term}</b> — {k.text} <button className="icon" onClick={() => s.set({ financial_knowledge: s.financial_knowledge.filter((x) => x.id !== k.id) })}>✕</button></li>
        ))}
      </ul>
      <div className="row">
        <input placeholder="Term" value={term} onChange={(e) => setTerm(e.target.value)} />
        <input placeholder="Description" style={{ flex: 2 }} value={text} onChange={(e) => setText(e.target.value)} />
        <button disabled={!term || !text} onClick={() => { s.set({ financial_knowledge: [...s.financial_knowledge, { id: `u${Date.now()}`, term, text }] }); setTerm(''); setText(''); }}>Add</button>
      </div>
    </details>
  );
}

/** Process 2: [human modify] script_1 -> script_2 */
function ScriptEditor() {
  const s = useApp();
  const script = currentScript(s)!;
  const [draft, setDraft] = useState<Script>(script);
  const [viewIdx, setViewIdx] = useState(s.script_versions.length - 1);
  useEffect(() => { setDraft(script); setViewIdx(s.script_versions.length - 1); }, [script, s.script_versions.length]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(script);
  const upd = (i: number, patch: Partial<Script['sections'][number]>) => setDraft({ ...draft, sections: draft.sections.map((x, j) => (j === i ? { ...x, ...patch } : x)) });

  return (
    <div className="script-editor">
      <div className="row between">
        <h2>Script <small>script_{s.script_versions.length}</small></h2>
        <div className="row">
          <select value={viewIdx} onChange={(e) => { const i = Number(e.target.value); setViewIdx(i); setDraft(s.script_versions[i]); }}>
            {s.script_versions.map((_, i) => <option key={i} value={i}>script_{i + 1}{i === s.script_versions.length - 1 ? ' (current)' : ''}</option>)}
          </select>
          <button className="primary" disabled={!dirty} onClick={() => s.set({ script_versions: [...s.script_versions, draft] })}>Save as script_{s.script_versions.length + 1}</button>
          <button disabled={!dirty} onClick={() => setDraft(script)}>Discard</button>
          <Step op="human modify" />
        </div>
      </div>
      <input className="title-input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
      {draft.sections.map((sec, i) => (
        <div key={sec.id} className="section-card">
          <div className="row">
            <span className="sec-id">{sec.id}</span>
            <input value={sec.heading} onChange={(e) => upd(i, { heading: e.target.value })} style={{ flex: 1 }} />
            <select value={sec.attribute} onChange={(e) => upd(i, { attribute: e.target.value as AttributeLabel })}>
              {ATTRIBUTE_LABELS.map((a) => <option key={a}>{a}</option>)}
            </select>
            <button className="icon" title="Delete section" onClick={() => setDraft({ ...draft, sections: draft.sections.filter((_, j) => j !== i) })}>✕</button>
          </div>
          <textarea rows={3} value={sec.narration} onChange={(e) => upd(i, { narration: e.target.value })} />
          <label>Data entities <input value={sec.data_entities.join(', ')} onChange={(e) => upd(i, { data_entities: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></label>
          <label>Visual cue <input value={sec.visual_cue} onChange={(e) => upd(i, { visual_cue: e.target.value })} /></label>
        </div>
      ))}
      <button onClick={() => {
        const n = Math.max(0, ...draft.sections.map((x) => Number(x.id.slice(1)) || 0)) + 1;
        setDraft({ ...draft, sections: [...draft.sections, { id: `s${n}`, heading: 'New section', narration: '', attribute: 'background', data_entities: [], visual_cue: '' }] });
      }}>+ Section</button>
      {s.script_versions.length > 0 && <button className="link" onClick={() => { if (confirm('Clear the whole project?')) s.set({ ...DEFAULTS, financial_knowledge: s.financial_knowledge, source_fragments: s.source_fragments }); }}>Clear project (keep sources)</button>}
    </div>
  );
}
