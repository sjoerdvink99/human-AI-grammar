// Process 1: r1* + r2 -[human select]-> r3* -> … -> r6 -[human assign]-> r7* -> … -[model train]~-> r9
import { useMemo, useState } from "react";
import type { ClientState } from "./api";
import type { Run } from "./App";
import { LabelPicker } from "./LabelPicker";

export function CorpusView({ state, run, pending, onTrained }: { state: ClientState; run: Run; pending: boolean; onTrained: () => void }) {
  if (state.documents.length === 0) return <LoadCorpus run={run} />;
  return (
    <>
      <SelectDocuments state={state} run={run} pending={pending} />
      {state.seedBatch.length > 0 && <SeedBatch key={state.seedBatch.join()} state={state} run={run} pending={pending} onTrained={onTrained} />}
    </>
  );
}

function LoadCorpus({ run }: { run: Run }) {
  const [textColumn, setTextColumn] = useState("");
  async function upload(file: File) {
    run("Loading CSV", "corpus/csv", { csv: await file.text(), textColumn });
  }
  return (
    <section className="card">
      <h2>Load a corpus</h2>
      <p>Start from a set of text documents with optional metadata columns.</p>
      <div className="row">
        <button className="primary" onClick={() => run("Loading sample corpus", "corpus/sample")}>
          Use sample corpus (48 customer messages)
        </button>
      </div>
      <div className="row">
        <label className="file">
          Upload CSV…
          <input type="file" accept=".csv,.tsv,text/csv" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </label>
        <input placeholder='text column (default: "text")' value={textColumn} onChange={(e) => setTextColumn(e.target.value)} />
      </div>
    </section>
  );
}

/** [human select] -> r3*: pick the working set from the r2 table. */
function SelectDocuments({ state, run, pending }: { state: ClientState; run: Run; pending: boolean }) {
  const [filter, setFilter] = useState("");
  const [checked, setChecked] = useState<Set<string>>(() => new Set(state.selection.length ? state.selection : state.documents.map((d) => d.id)));
  const shown = useMemo(() => {
    const f = filter.toLowerCase();
    return state.documents.filter(
      (d) => !f || d.text.toLowerCase().includes(f) || Object.values(d.meta).some((v) => v.toLowerCase().includes(f)),
    );
  }, [filter, state.documents]);
  const toggle = (id: string) => {
    const s = new Set(checked);
    s.has(id) ? s.delete(id) : s.add(id);
    setChecked(s);
  };
  const committed = new Set(state.selection);
  const changed = checked.size !== committed.size || [...checked].some((id) => !committed.has(id));

  return (
    <section className="card">
      <div className="card-head">
        <h2>Corpus <small>{state.documents.length} documents · {checked.size} selected</small></h2>
        <div className="row">
          <input placeholder="Filter text or metadata…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <button onClick={() => setChecked(new Set([...checked, ...shown.map((d) => d.id)]))}>Select shown</button>
          <button onClick={() => { const s = new Set(checked); shown.forEach((d) => s.delete(d.id)); setChecked(s); }}>Deselect shown</button>
          <button
            className="primary"
            disabled={pending || checked.size < 4 || (!changed && state.selection.length > 0)}
            onClick={() =>
              (state.classifiers.length === 0 || confirm("Changing the selection starts over: labels and classifiers are discarded.")) &&
              run("Extracting features and a seed batch", "p1/select", { ids: [...checked] })
            }
          >
            {state.selection.length ? "Update selection" : "Use selection"}
          </button>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th />
              <th>id</th>
              <th>text</th>
              {state.columns.map((c) => <th key={c}>{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map((d) => (
              <tr key={d.id} className={checked.has(d.id) ? "sel" : ""} onClick={() => toggle(d.id)}>
                <td><input type="checkbox" readOnly checked={checked.has(d.id)} /></td>
                <td className="mono">{d.id}</td>
                <td>{d.text}</td>
                {state.columns.map((c) => <td key={c}>{d.meta[c]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** r5 + r6 shown together; [human assign] -> r7*; then compose r8 and train r9. */
function SeedBatch({ state, run, pending, onTrained }: { state: ClientState; run: Run; pending: boolean; onTrained: () => void }) {
  const [labels, setLabels] = useState<Record<string, string>>(state.seedLabels);
  const byId = new Map(state.documents.map((d) => [d.id, d]));
  const used = [...new Set(Object.values(labels).filter(Boolean))];
  const distinct = used.length;
  const trained = state.classifiers.length > 0;

  return (
    <section className="card">
      <h2>Seed batch</h2>
      <p className="instruction">{state.batchInstruction}</p>
      <ol className="batch">
        {state.seedBatch.map((id) => (
          <li key={id}>
            <div className="doc">{byId.get(id)?.text} <span className="mono muted">{id}</span></div>
            <LabelPicker
              options={used}
              value={labels[id] ?? ""}
              onChange={(v) => setLabels({ ...labels, [id]: v })}
              disabled={trained}
            />
          </li>
        ))}
      </ol>
      <div className="row">
        <button
          className="primary"
          disabled={pending || distinct < 2 || trained}
          onClick={async () => (await run("Composing the training set and training the classifier", "p1/train", { labels })) && onTrained()}
        >
          Compose training set &amp; train
        </button>
        {trained ? <span className="muted">Trained — continue in “Teach”.</span> : distinct < 2 && <span className="muted">Use at least two different labels.</span>}
      </div>
    </section>
  );
}
