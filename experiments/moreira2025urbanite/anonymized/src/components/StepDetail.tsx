// Selected step: Process 3 (generate code), 7 (instruction → code), 8 (code → instruction), 9 (parameters).
import { useEffect, useState } from 'react';
import type { Param } from '../../shared/types.ts';
import { api, useAction } from '../lib/api.ts';
import { applyParams, extractParams } from '../lib/params.ts';
import { last, usePlan, type StepWork } from '../state.ts';
import { CodeEditor } from './CodeEditor.tsx';
import { RunPanel } from './RunPanel.tsx';
import { AskPanel } from './AskPanel.tsx';

export function StepDetail() {
  const { state, update } = usePlan();
  const { busy, error, run, setError } = useAction();
  const id = state.selectedStep!;
  const node = state.r8!.nodes.find((n) => n.id === id);
  const work: StepWork = state.steps[id] ?? { r15: [], r16: [] };
  const r15 = last(work.r15) ?? '';
  const r16 = last(work.r16) ?? '';
  const [r15Draft, setR15Draft] = useState(r15);
  const [r16Draft, setR16Draft] = useState(r16);
  const [r21, setR21] = useState<Param[] | null>(null);
  useEffect(() => setR15Draft(r15), [r15, id]);
  useEffect(() => setR16Draft(r16), [r16, id]);
  useEffect(() => setR21(null), [id, r16]);

  if (!node) return <section className="panel"><div className="empty">This step is not in the current workflow version.</div></section>;

  const push = (patch: Partial<StepWork>) =>
    update((s) => {
      const w = s.steps[id] ?? { r15: [], r16: [] };
      return { steps: { ...s.steps, [id]: { r15: [...w.r15, ...(patch.r15 ?? [])], r16: [...w.r16, ...(patch.r16 ?? [])] } } };
    });

  // P3 — model generate: r8 + r15 → r16
  const generate = (instruction: string) => run('Generating code', async () => push({ r16: [await api<string>('generate-code', { graph: state.r8, title: node.title, r15: instruction })] }));

  // P7 — human modify r15 → r15_2; model modify r15_2 + r16 → r16_2
  const instructionToCode = () =>
    run('Updating code to match the instruction', async () => {
      const r15_2 = r15Draft.trim();
      push({ r15: [r15_2] });
      push({ r16: [await api<string>('update-code', { r15: r15_2, r16, columns: state.r8!.columns })] });
    });

  // P8 — human modify r16 → r16_3; model translate r16_3 (+ r15) → r15_3
  const codeToInstruction = () =>
    run('Describing the edited code', async () => {
      const r16_3 = r16Draft;
      push({ r16: [r16_3] });
      push({ r15: [await api<string>('describe-code', { r15, r16: r16_3 })] });
    });

  // P9 — tool extract r16 → r21; human modify r21 → r21_2; tool modify → r16_4; model translate → r15_4
  const extract = () => setR21(extractParams(r16));
  const applyAndDescribe = () => {
    let r16_4: string;
    try {
      r16_4 = applyParams(r16, r21!);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    run('Describing the re-parameterised code', async () => {
      push({ r16: [r16_4] });
      push({ r15: [await api<string>('describe-code', { r15, r16: r16_4 })] });
    });
  };

  const r15Dirty = r15Draft.trim() !== r15.trim();
  const r16Dirty = r16Draft !== r16;
  const original = extractParams(r16);

  return (
    <section className="panel step-detail">
      <h2>{node.title} <code className="muted">{id}</code></h2>

      <h3>Instruction <span className="id">r15 · v{work.r15.length}</span></h3>
      <textarea rows={4} value={r15Draft} onChange={(e) => setR15Draft(e.target.value)} />
      <div className="row">
        {r16 ? (
          <button disabled={!r15Dirty || !!busy} onClick={instructionToCode}>Update code from instruction ↓</button>
        ) : (
          <button className="primary" disabled={!!busy || !r15Draft.trim()} onClick={() => { if (r15Dirty) push({ r15: [r15Draft.trim()] }); generate(r15Draft.trim()); }}>Generate code ↓</button>
        )}
        {r15Dirty && <button className="link" onClick={() => setR15Draft(r15)}>discard</button>}
        <History label="instruction" versions={work.r15} />
      </div>

      <h3>Code <span className="id">r16 · {work.r16.length ? `v${work.r16.length}` : 'none'}</span> <span className="muted small">SQLite, table <code>data</code></span></h3>
      {r16 || r16Draft ? (
        <>
          <CodeEditor value={r16Draft} onChange={setR16Draft} rows={9} />
          <div className="row">
            <button disabled={!r16Dirty || !!busy || !r16Draft.trim()} onClick={codeToInstruction}>Update instruction from code ↑</button>
            {r16Dirty && <button className="link" onClick={() => setR16Draft(r16)}>discard</button>}
            <button disabled={!!busy} onClick={() => generate(r15)}>Regenerate</button>
            <History label="code" versions={work.r16} mono />
          </div>
        </>
      ) : (
        <div className="empty">No code yet.</div>
      )}
      {busy && <div className="loading">{busy}…</div>}
      {error && <div className="error">{error}</div>}

      {r16 && (
        <>
          <h3>Parameters <span className="id">r21</span></h3>
          {!r21 ? (
            <button disabled={r16Dirty || !!busy} onClick={extract}>Extract parameters</button>
          ) : r21.length === 0 ? (
            <div className="empty">No literals in this code.</div>
          ) : (
            <>
              <table className="params">
                <tbody>
                  {r21.map((p, i) => (
                    <tr key={i}>
                      <td><code>{p.name}</code></td>
                      <td className="muted small">{p.kind}</td>
                      <td><input type={p.kind === 'number' ? 'number' : 'text'} step="any" value={p.value} onChange={(e) => setR21(r21.map((q, j) => (j === i ? { ...q, value: e.target.value } : q)))} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="row">
                <button className="primary" disabled={!!busy || r21.every((p, i) => p.value === original[i]?.value)} onClick={applyAndDescribe}>Apply parameters</button>
                <button className="link" onClick={() => setR21(null)}>close</button>
              </div>
            </>
          )}
          <RunPanel stepId={id} code={r16} />
          <AskPanel stepTitle={node.title} code={r16} />
        </>
      )}
    </section>
  );
}

function History({ label, versions, mono }: { label: string; versions: string[]; mono?: boolean }) {
  if (versions.length < 2) return null;
  return (
    <details className="history">
      <summary>{versions.length} {label} versions</summary>
      {versions.map((v, i) => (mono ? <pre key={i}><b>v{i + 1}</b>{'\n'}{v}</pre> : <p key={i}><b>v{i + 1}</b> {v}</p>)).reverse()}
    </details>
  );
}
