// Process 1: [human select] model_choice -> [human specify] input_mapping -> [model evaluate]~ -> model_data_1
import { useState } from 'react';
import type { CatalogModel, InputMapping, ModelData, Row, Table } from '../types';
import { evaluateBatch } from '../api';
import { EditableTable } from './EditableTable';

interface Props {
  catalog: CatalogModel[];
  catalogError: string | null;
  persona: Table;
  modelChoice: string | null;
  setModelChoice: (id: string) => void;
  mapping: InputMapping;
  setMapping: (m: InputMapping) => void;
  modelData: ModelData | null;
  setModelData: (d: ModelData) => void;
  onNewModelData: () => void;
}

const BATCH = 3;
const PARALLEL = 3;

export function ModelView(p: Props) {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);
  const model = p.catalog.find((m) => m.id === p.modelChoice) ?? null;
  const personaCols = p.persona.columns.filter((c) => c !== 'id');
  const mappingComplete = !!model && model.inputs.every((i) => p.mapping[i.slot] && personaCols.includes(p.mapping[i.slot]));

  const outputColumnName = (name: string) => (p.persona.columns.includes(name) ? `model_${name}` : name);

  const run = async (onlyIds?: string[]) => {
    if (!model || !mappingComplete) return;
    if (!onlyIds && p.modelData && !confirm('Running the model creates new model data and clears the testing rounds. Continue?')) return;
    setRunning(true);
    setError(null);
    const outCols = model.outputs.map((o) => outputColumnName(o.name));
    const targetRows = p.persona.rows.filter((r) => !onlyIds || onlyIds.includes(r.id));
    // Start from existing data when re-running some rows, otherwise from empty outputs.
    let data: ModelData =
      onlyIds && p.modelData
        ? p.modelData
        : {
            version: 1,
            modelId: model.id,
            columns: [...p.persona.columns, ...outCols],
            outputColumns: outCols,
            rows: p.persona.rows.map((r) => ({ ...r, ...Object.fromEntries(outCols.map((c) => [c, ''])) }) as Row),
            rowErrors: {},
          };
    if (!onlyIds) p.onNewModelData();
    p.setModelData(data);
    const batches: Row[][] = [];
    for (let i = 0; i < targetRows.length; i += BATCH) batches.push(targetRows.slice(i, i + BATCH));
    setProgress({ done: 0, total: targetRows.length });
    let done = 0;
    const worker = async () => {
      while (batches.length) {
        const batch = batches.shift()!;
        const req = batch.map((r) => ({ id: r.id, inputs: Object.fromEntries(model.inputs.map((i) => [i.slot, String(r[p.mapping[i.slot]] ?? '')])) }));
        try {
          const res = await evaluateBatch(model.id, req);
          const byId = new Map(res.map((x) => [x.id, x]));
          const rowErrors = { ...data.rowErrors };
          data = {
            ...data,
            rows: data.rows.map((r) => {
              const out = byId.get(r.id);
              if (!out) return r;
              if (out.error) rowErrors[r.id] = out.error;
              else delete rowErrors[r.id];
              return { ...r, ...Object.fromEntries(model.outputs.map((o) => [outputColumnName(o.name), out.outputs[o.name] ?? ''])) };
            }),
            rowErrors,
          };
        } catch (e) {
          const rowErrors = { ...data.rowErrors };
          batch.forEach((r) => (rowErrors[r.id] = (e as Error).message));
          data = { ...data, rowErrors };
        }
        done += batch.length;
        setProgress({ done, total: targetRows.length });
        p.setModelData(data);
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    setRunning(false);
    if (Object.keys(data.rowErrors).length) setError(`${Object.keys(data.rowErrors).length} row(s) had problems; see the ⚠ marks.`);
  };

  return (
    <div className="page">
      <section className="card">
        <header><h2>1 · Choose a model <span className="id">model_catalog → model_choice</span></h2></header>
        {p.catalogError && <p className="error">{p.catalogError}</p>}
        <div className="catalog">
          {p.catalog.map((m) => (
            <button key={m.id} className={'model-card' + (p.modelChoice === m.id ? ' chosen' : '')} onClick={() => p.setModelChoice(m.id)}>
              <div className="task">{m.task}</div>
              <div className="name">{m.name}</div>
              <div className="desc">{m.description}</div>
              <div className="io"><b>in:</b> {m.inputs.map((i) => i.slot).join(', ')}</div>
              <div className="io"><b>out:</b> {m.outputs.map((o) => o.type === 'enum' ? `${o.name} (${o.values!.join('/')})` : o.name).join(', ')}</div>
            </button>
          ))}
        </div>
      </section>

      {model && (
        <section className="card">
          <header><h2>2 · Map persona data to model inputs <span className="id">input_mapping</span></h2></header>
          <div className="mapping">
            {model.inputs.map((i) => (
              <label key={i.slot}>
                <span><b>{i.slot}</b> <span className="muted">{i.description}</span></span>
                <select value={p.mapping[i.slot] ?? ''} onChange={(e) => p.setMapping({ ...p.mapping, [i.slot]: e.target.value })}>
                  <option value="">— persona column —</option>
                  {personaCols.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                {p.mapping[i.slot] && p.persona.rows[0] && <span className="muted example">e.g. “{String(p.persona.rows[0][p.mapping[i.slot]] ?? '').slice(0, 60)}”</span>}
              </label>
            ))}
          </div>
          <div className="row gap">
            <button className="primary" disabled={!mappingComplete || running || !p.persona.rows.length} onClick={() => run()}>
              {running ? 'Running…' : p.modelData ? 'Re-run model on all personas' : `Run ${model.name} on ${p.persona.rows.length} personas`}
            </button>
            {p.modelData && Object.keys(p.modelData.rowErrors).length > 0 && !running && (
              <button onClick={() => run(Object.keys(p.modelData!.rowErrors))}>Retry rows with problems</button>
            )}
            {running && (
              <div className="progress"><div style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} /><span>{progress.done}/{progress.total}</span></div>
            )}
          </div>
          {error && <p className="error">{error}</p>}
        </section>
      )}

      {p.modelData && (
        <section className="card">
          <header><h2>3 · Model data <span className="id">model_data v{p.modelData.version}</span></h2></header>
          <p className="muted">Model outputs (highlighted) next to each persona. Continue on the <b>Design</b> tab.</p>
          <EditableTable
            table={p.modelData}
            highlightColumns={p.modelData.outputColumns}
            rowBadge={(r) => (p.modelData!.rowErrors[r.id] ? <span title={p.modelData!.rowErrors[r.id]} className="warn">⚠</span> : running && p.modelData!.outputColumns.every((c) => r[c] === '') ? <span className="spinner" /> : null)}
          />
        </section>
      )}
    </div>
  );
}
