// Process 1: r1 + r2 → [model_1 decompose] → r3 → [tool_1 match] → r4 → [model_1 assign] → r5
//            → [model_1 compose]~ → r6 → [model_1 compose]~ → r7
import { post } from "../api";
import { Empty, Panel, Status, StepButton } from "../components/Step";
import { useProject, useStep } from "../store";
import type { Chunk, ChunkLabel, Outline, RelevantChunk, SectionDraft } from "../../shared/types";
import { SAMPLE_DOCUMENTS, SAMPLE_QUESTIONS } from "../sample";

export function SourceView({ onDone }: { onDone: () => void }) {
  const { project, update } = useProject();
  const { busy, error, run } = useStep();
  const { documents, questions, chunks, relevant, labels, sectionDrafts } = project;

  const decompose = async () => {
    const r3 = await post<Chunk[]>("/api/p1/decompose", { documents: documents.filter((d) => d.text.trim()) });
    update({ chunks: r3, relevant: [], labels: [], sectionDrafts: [] });
    return r3;
  };
  const match = async (r3 = chunks) => {
    const r4 = await post<RelevantChunk[]>("/api/p1/match", { chunks: r3, questions: questions.filter((q) => q.trim()) });
    update({ relevant: r4 });
    return r4;
  };
  const assign = async (r3 = chunks, r4 = relevant) => {
    const r5 = await post<ChunkLabel[]>("/api/p1/assign", { chunks: r3, relevant: r4 });
    update({ labels: r5 });
    return r5;
  };
  const composeSections = async (r3 = chunks, r5 = labels) => {
    const r6 = await post<SectionDraft[]>("/api/p1/compose-sections", { chunks: r3, labels: r5 });
    update({ sectionDrafts: r6 });
    return r6;
  };
  const composeOutline = async (r6 = sectionDrafts) => {
    const r7 = await post<Outline>("/api/p1/compose-outline", { sectionDrafts: r6 });
    update((p) => ({ outlineVersions: [...p.outlineVersions, r7] }));
  };

  const runAll = () =>
    run("process 1", async () => {
      const r3 = await decompose();
      const r4 = await match(r3);
      const r5 = await assign(r3, r4);
      const r6 = await composeSections(r3, r5);
      await composeOutline(r6);
      onDone();
    });

  const relMap = new Map(relevant.map((r) => [r.chunkId, r]));
  const labelMap = new Map(labels.map((l) => [l.chunkId, l.role]));
  const canRun = documents.some((d) => d.text.trim());

  const readFiles = async (files: FileList | null) => {
    if (!files) return;
    const docs = await Promise.all([...files].map(async (f, i) => ({ id: `d${Date.now()}${i}`, title: f.name, text: await f.text() })));
    update((p) => ({ documents: [...p.documents, ...docs] }));
  };

  return (
    <div className="view">
      <div className="cols">
        <Panel title="Source documents" rep="r1*" actions={<>
          <button onClick={() => update((p) => ({ documents: [...p.documents, { id: `d${Date.now()}`, title: `Document ${p.documents.length + 1}`, text: "" }] }))}>+ Add</button>
          <label className="filebtn">Upload .txt/.md<input type="file" accept=".txt,.md" multiple onChange={(e) => readFiles(e.target.files)} /></label>
          <button onClick={() => update({ documents: SAMPLE_DOCUMENTS, questions: SAMPLE_QUESTIONS })}>Load sample</button>
        </>}>
          {documents.length === 0 && <Empty>Paste or upload the articles, reports or notes the story should be built from.</Empty>}
          {documents.map((d, i) => (
            <div key={d.id} className="doc">
              <div className="row">
                <input value={d.title} onChange={(e) => update({ documents: documents.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} />
                <button className="ghost" onClick={() => update({ documents: documents.filter((_, j) => j !== i) })}>✕</button>
              </div>
              <textarea rows={8} value={d.text} placeholder="Document text…" onChange={(e) => update({ documents: documents.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
            </div>
          ))}
        </Panel>
        <Panel title="Focus questions" rep="r2*" actions={<button onClick={() => update({ questions: [...questions, ""] })}>+ Add</button>}>
          {questions.length === 0 && <Empty>What should the story answer? Chunks are matched against these.</Empty>}
          {questions.map((q, i) => (
            <div key={i} className="row">
              <input value={q} placeholder="e.g. How fast is solar growing?" onChange={(e) => update({ questions: questions.map((x, j) => (j === i ? e.target.value : x)) })} />
              <button className="ghost" onClick={() => update({ questions: questions.filter((_, j) => j !== i) })}>✕</button>
            </div>
          ))}
        </Panel>
      </div>

      <div className="toolbar">
        <button className="primary" disabled={!canRun || !!busy} onClick={runAll}>▶ Build story outline (process 1)</button>
        <span className="sep">or step by step:</span>
        <StepButton op="model_1 decompose" label="Chunk" busy={busy} disabled={!canRun} onClick={() => run("model_1 decompose", async () => { await decompose(); })} />
        <StepButton op="tool_1 match" label="Match" busy={busy} disabled={!chunks.length} onClick={() => run("tool_1 match", async () => { await match(); })} />
        <StepButton op="model_1 assign" label="Label" busy={busy} disabled={!chunks.length} onClick={() => run("model_1 assign", async () => { await assign(); })} />
        <StepButton op="model_1 compose" generative label="Sections" busy={busy} disabled={!labels.length} onClick={() => run("model_1 compose", async () => { await composeSections(); })} />
        <StepButton op="model_1 compose" generative label="Outline" busy={busy} disabled={!sectionDrafts.length} onClick={() => run("model_1 compose", async () => { await composeOutline(); onDone(); })} />
      </div>
      <Status busy={busy} error={error} />

      <div className="cols">
        <Panel title="Chunks · relevance · role" rep="r3* r4* r5*">
          {chunks.length === 0 ? <Empty>No chunks yet.</Empty> : (
            <table className="grid">
              <thead><tr><th>#</th><th>Chunk</th><th>Match (r4)</th><th>Role (r5)</th></tr></thead>
              <tbody>
                {chunks.map((c) => {
                  const r = relMap.get(c.id);
                  const role = labelMap.get(c.id);
                  return (
                    <tr key={c.id} className={role === "omit" ? "dim" : ""}>
                      <td>{c.id}</td>
                      <td>{c.text}</td>
                      <td>{r ? <span className="score" title={r.question}><span style={{ width: `${Math.min(100, r.score * 200)}%` }} />{r.score}</span> : ""}</td>
                      <td>{role ? <span className={`chip role-${role}`}>{role}</span> : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel title="Section drafts" rep="r6*">
          {sectionDrafts.length === 0 ? <Empty>No drafts yet.</Empty> : sectionDrafts.map((s, i) => (
            <div key={i} className="draft"><span className={`chip role-${s.role}`}>{s.role}</span> {s.text}</div>
          ))}
        </Panel>
      </div>
    </div>
  );
}
