import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import { runPipeline } from './core/pipeline';
import { generateFromSpan, generateLFs, lfStats, makeLF, selectLFs } from './core/generate';
import { labeledAccuracy, predict, trainLabelModel } from './core/labelModel';
import { coveredRows, evidenceSpans, lfVotes } from './core/match';
import { extractPrimitives } from './core/primitives';
import { aggregateVotes, kmeans, rankRows, remapLabels, remapLFs, type LabelMapping } from './core/tools';
import type { Row, Schema } from './core/types';
import { clearState, initialState, loadState, saveState, type AppState } from './state';
import { SetupView } from './components/SetupView';
import { SchemaForm } from './components/SchemaForm';
import { DataTable } from './components/DataTable';
import { LFPanel } from './components/LFPanel';
import { ModelPanel } from './components/ModelPanel';
import { ExplorePanel } from './components/ExplorePanel';
import { LlmPanel } from './components/LlmPanel';
import { SchemaEditor } from './components/SchemaEditor';
import { Toolbar } from './components/Toolbar';

type Tab = 'lfs' | 'model' | 'explore' | 'llm' | 'schema';

export function buildRows(raw: Array<Record<string, string>>, textColumn: string): Row[] {
  return raw
    .map((r, i) => ({
      id: `row${i + 1}`,
      text: String(r[textColumn] ?? ''),
      extra: Object.fromEntries(Object.entries(r).filter(([k]) => k !== textColumn).map(([k, v]) => [k, String(v ?? '')])),
    }))
    .filter((r) => r.text.trim());
}

export default function App() {
  const [s, setS] = useState<AppState>(loadState);
  const [tab, setTab] = useState<Tab>('lfs');
  const [editing, setEditing] = useState<{ id: string; code: string } | null>(null); // r6_2 draft (P5)
  const [schemaOpen, setSchemaOpen] = useState(false);
  const pendingRun = useRef<string | null>(null);

  useEffect(() => saveState(s), [s]);
  const update = useCallback((patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) => {
    setS((prev) => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }));
  }, []);

  // ---------- Process 2: tool_2 extract → tool_1 generate → tool_1 select → model_1 train → model_1 assign → tool_2 match
  const runP2 = useCallback((trigger: string) => {
    setS((prev) => {
      if (!prev.schema) return prev;
      const res = runPipeline(prev.rows, prev.schema, prev.humanLabels, prev.candidates);
      const covered = new Set(res.predictions.filter((p) => !p.abstain).map((p) => p.rowId)).size;
      const round = {
        round: prev.rounds.length + 1,
        at: new Date().toLocaleTimeString(),
        labeled: prev.humanLabels.length,
        primitives: res.primitives.length,
        candidates: res.candidates.length,
        selected: res.selected.length,
        coverage: prev.rows.length ? covered / prev.rows.length : 0,
        accuracy: labeledAccuracy(res.predictions, prev.humanLabels),
        trigger,
      };
      return {
        ...prev,
        primitivesCount: res.primitives.length,
        candidates: res.candidates,
        selected: res.selected,
        weights: res.weights,
        predictions: res.predictions,
        evidence: res.evidence,
        rounds: [...prev.rounds, round].slice(-50),
        stale: false,
      };
    });
  }, []);

  // Loop of process 2: human assign → back to r1 + r2 + r3, rerun when autoRun is on (debounced).
  useEffect(() => {
    if (!pendingRun.current) return;
    const t = setTimeout(() => {
      if (pendingRun.current) runP2(pendingRun.current);
      pendingRun.current = null;
    }, 350);
    return () => clearTimeout(t);
  }, [s.humanLabels, runP2]);

  // ---------- Process 1: human assign r3
  const assignLabel = (rowId: string, label: string | null) => {
    update((prev) => {
      const rest = prev.humanLabels.filter((l) => l.rowId !== rowId);
      return { humanLabels: label ? [...rest, { rowId, label }] : rest, stale: true };
    });
    if (s.autoRun && s.schema) pendingRun.current = 'label';
  };

  // ---------- Process 3: human select r10 → model_1 train r11 → model_1 assign r12
  const trainPicked = () => {
    if (!s.schema) return;
    const lfs = s.candidates.filter((l) => s.picked.includes(l.id));
    const weights = trainLabelModel(lfs, s.rows, s.humanLabels, s.schema.labels);
    update({ custom: { weights, predictions: predict(weights, lfs, s.rows), lfIds: lfs.map((l) => l.id) } });
  };

  // ---------- Process 4: human select r13 → tool_1 generate r5_2
  const lfFromSpan = (phrase: string, rowId: string) => {
    if (!s.schema) return;
    const rowLabel = s.humanLabels.find((l) => l.rowId === rowId)?.label ?? s.predictions.find((p) => p.rowId === rowId && !p.abstain)?.label;
    const next = generateFromSpan(phrase, s.rows, s.humanLabels, s.candidates, s.schema.labels, rowLabel);
    update({ candidates: next, stale: next.length !== s.candidates.length || s.stale });
    setTab('lfs');
  };

  // ---------- Process 5: human modify r6 → r6_2 (save the draft)
  const saveEdit = (id: string, code: string) => {
    const lf = makeLF(code, 'user');
    update((prev) => ({
      candidates: [...prev.candidates.filter((l) => l.id !== id && l.id !== lf.id), lf],
      selected: [...prev.selected.filter((l) => l.id !== id && l.id !== lf.id), lf],
      picked: prev.picked.map((p) => (p === id ? lf.id : p)),
      focusedLF: prev.focusedLF === id ? lf.id : prev.focusedLF,
      stale: true,
    }));
    setEditing(null);
  };

  const deleteLF = (id: string) => {
    update((prev) => ({
      candidates: prev.candidates.filter((l) => l.id !== id),
      selected: prev.selected.filter((l) => l.id !== id),
      picked: prev.picked.filter((p) => p !== id),
      focusedLF: prev.focusedLF === id ? null : prev.focusedLF,
      stale: true,
    }));
  };

  // ---------- Process 6: human select r15 → tool_2 match r16
  const focused = s.candidates.find((l) => l.id === s.focusedLF) ?? s.selected.find((l) => l.id === s.focusedLF) ?? null;
  const covered = useMemo(() => (focused ? new Set(coveredRows(s.rows, focused)) : null), [focused, s.rows]);

  // ---------- Process 7: human modify r2 → r2_2 + r17, tool_1 assign r3_2, generate r18, select r19, train r20, assign r21
  const applySchemaEdit = (newSchema: Schema, mapping: LabelMapping) => {
    setS((prev) => {
      const r17 = remapLFs(prev.selected, mapping, newSchema);
      const r3_2 = remapLabels(prev.humanLabels, mapping, newSchema);
      const generated = generateLFs(extractPrimitives(prev.rows, r3_2, newSchema.labels), newSchema.labels, []);
      const ids = new Set(r17.map((l) => l.id));
      const r18 = [...r17, ...generated.filter((l) => !ids.has(l.id))];
      const r19 = selectLFs(r18, prev.rows, r3_2, newSchema.labels);
      const r20 = trainLabelModel(r19, prev.rows, r3_2, newSchema.labels);
      const r21 = predict(r20, r19, prev.rows);
      const covered = new Set(r21.filter((p) => !p.abstain).map((p) => p.rowId)).size;
      return {
        ...prev,
        schema: newSchema,
        schemaVersion: prev.schemaVersion + 1,
        humanLabels: r3_2,
        candidates: r18,
        selected: r19,
        weights: r20,
        predictions: r21,
        evidence: evidenceSpans(prev.rows, r19, r21),
        custom: null,
        picked: prev.picked.filter((p) => r18.some((l) => l.id === p)),
        llmLabels: [],
        rounds: [...prev.rounds, {
          round: prev.rounds.length + 1, at: new Date().toLocaleTimeString(), labeled: r3_2.length, primitives: 0,
          candidates: r18.length, selected: r19.length, coverage: prev.rows.length ? covered / prev.rows.length : 0,
          accuracy: labeledAccuracy(r21, r3_2), trigger: `schema v${prev.schemaVersion + 1}`,
        }],
        stale: false,
      };
    });
    setSchemaOpen(false);
  };

  // ---------- Process 8: tool_3 assign r24 (after model_2 translate, done in ExplorePanel)
  const recluster = (k: number, aspect = s.aspect, embs = s.embeddings[aspect]) => {
    if (!embs) return update({ clusterK: k, clusters: [] });
    update({ clusterK: k, clusters: kmeans(embs, k).tags });
  };

  // ---------- Process 10: human specify r27 → tool_2 match r28 → tool_3 assign r29
  const voteLabels = useMemo(() => {
    if (s.aggregation === 'off') return null;
    const r28 = lfVotes(s.rows, s.candidates);
    return aggregateVotes(r28, s.aggregation, s.candidates.map((l) => l.id));
  }, [s.aggregation, s.rows, s.candidates]);

  // ---------- Process 11: human specify r30 → tool_3 rank r31
  const ranked = useMemo(() => rankRows(s.rows, s.predictions, s.sortKey, s.humanLabels), [s.rows, s.predictions, s.sortKey, s.humanLabels]);

  const stats = useMemo(() => lfStats(s.candidates, s.rows, s.humanLabels), [s.candidates, s.rows, s.humanLabels]);

  // ---------- dataset loading
  const loadCsv = (text: string, name: string) => {
    const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true });
    const columns = parsed.meta.fields ?? [];
    setS({ ...initialState, columns, rawRows: parsed.data, datasetName: name });
  };

  const reset = () => {
    if (!confirm('Discard the dataset, schema, labels and LFs?')) return;
    clearState();
    setS(initialState);
  };

  if (!s.rawRows.length) return <SetupView onLoad={loadCsv} />;

  // ---------- Process 1: human generate r2
  if (!s.schema) {
    return (
      <SchemaForm
        columns={s.columns}
        sample={s.rawRows.slice(0, 5)}
        datasetName={s.datasetName}
        onCancel={reset}
        onCreate={(schema) => update({ schema, schemaVersion: 1, rows: buildRows(s.rawRows, schema.textColumn) })}
      />
    );
  }

  const labels = s.schema.labels;
  const labeledCount = s.humanLabels.length;
  const previewLF = editing ? { id: editing.id, code: editing.code, source: 'user' as const } : null;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">System X <span className="muted">· weak supervision</span></div>
        <div className="schema-chip" title={s.schema.description}>
          <b>{s.schema.name}</b> <span className="muted">(schema v{s.schemaVersion})</span>
          {labels.map((l) => <span key={l} className="pill" data-label={l}>{l}</span>)}
        </div>
        <div className="spacer" />
        <div className="muted">{s.datasetName} · {s.rows.length} rows · {labeledCount} labelled</div>
        <label className="toggle" title="Rerun the pipeline whenever you label a row">
          <input type="checkbox" checked={s.autoRun} onChange={(e) => update({ autoRun: e.target.checked })} /> auto-run
        </label>
        <button className={s.stale ? 'primary pulse' : 'primary'} onClick={() => runP2('manual')}>
          Run pipeline{s.stale ? ' •' : ''}
        </button>
        <button onClick={reset} className="ghost">New dataset</button>
      </header>
      <div className="main">
        <section className="table-area">
          <Toolbar
            sortKey={s.sortKey}
            onSort={(sortKey) => update({ sortKey })}
            aggregation={s.aggregation}
            onAggregation={(aggregation) => update({ aggregation })}
            focused={focused}
            coveredCount={covered?.size ?? 0}
            onClearFocus={() => update({ focusedLF: null })}
          />
          <DataTable
            rows={ranked}
            labels={labels}
            humanLabels={s.humanLabels}
            predictions={s.predictions}
            evidence={s.evidence}
            filter={covered}
            preview={previewLF}
            custom={s.custom?.predictions ?? null}
            clusters={s.clusters}
            llmLabels={s.llmLabels}
            voteLabels={voteLabels}
            onAssign={assignLabel}
            onSpan={lfFromSpan}
          />
        </section>
        <aside className="side">
          <nav className="tabs">
            {([['lfs', `LFs (${s.selected.length}/${s.candidates.length})`], ['model', 'Model'], ['explore', 'Explore'], ['llm', 'LLM labels'], ['schema', 'Schema']] as const).map(([k, t]) => (
              <button key={k} className={tab === k ? 'tab active' : 'tab'} onClick={() => setTab(k)}>{t}</button>
            ))}
          </nav>
          <div className="tab-body">
            {tab === 'lfs' && (
              <LFPanel
                candidates={s.candidates}
                selected={s.selected}
                stats={stats}
                labels={labels}
                picked={s.picked}
                focusedLF={s.focusedLF}
                editing={editing}
                rows={s.rows}
                onPick={(picked) => update({ picked })}
                onTrainPicked={trainPicked}
                onFocus={(id) => update({ focusedLF: s.focusedLF === id ? null : id })}
                onEdit={setEditing}
                onSaveEdit={saveEdit}
                onDelete={deleteLF}
                onAdd={(code) => update((prev) => ({ candidates: [...prev.candidates, makeLF(code, 'user')], stale: true }))}
                custom={s.custom}
                humanLabels={s.humanLabels}
              />
            )}
            {tab === 'model' && <ModelPanel state={s} />}
            {tab === 'explore' && (
              <ExplorePanel
                rows={s.rows}
                aspect={s.aspect}
                embeddings={s.embeddings}
                clusters={s.clusters}
                k={s.clusterK}
                predictions={s.predictions}
                labels={labels}
                onAspect={(aspect) => { update({ aspect }); recluster(s.clusterK, aspect, s.embeddings[aspect]); }}
                onEmbeddings={(aspect, embs) => {
                  update((prev) => ({ embeddings: { ...prev.embeddings, [aspect]: embs } }));
                  recluster(s.clusterK, aspect, embs);
                }}
                onK={(k) => recluster(k)}
              />
            )}
            {tab === 'llm' && (
              <LlmPanel
                rows={s.rows}
                humanLabels={s.humanLabels}
                mode={s.llmMode}
                llmLabels={s.llmLabels}
                predictions={s.predictions}
                onMode={(llmMode) => update({ llmMode })}
                onLabels={(llmLabels) => update({ llmLabels })}
              />
            )}
            {tab === 'schema' && (
              <div className="panel">
                <h3>Label schema <span className="muted">v{s.schemaVersion}</span></h3>
                <p><b>{s.schema.name}</b></p>
                <p className="muted">{s.schema.description || 'No description.'}</p>
                <p>Text column: <code>{s.schema.textColumn}</code></p>
                <ul>{labels.map((l) => <li key={l}><span className="pill" data-label={l}>{l}</span> {s.humanLabels.filter((h) => h.label === l).length} labelled</li>)}</ul>
                <button className="primary" onClick={() => setSchemaOpen(true)}>Edit schema…</button>
              </div>
            )}
          </div>
        </aside>
      </div>
      {schemaOpen && <SchemaEditor schema={s.schema} humanLabels={s.humanLabels} selected={s.selected} onCancel={() => setSchemaOpen(false)} onApply={applySchemaEdit} />}
      <LabelColors labels={labels} />
    </div>
  );
}

/** Injects one CSS rule per label so pills get consistent colours everywhere. */
function LabelColors({ labels }: { labels: string[] }) {
  const PALETTE = ['#2f6fdf', '#e0803a', '#2a9d6f', '#c2417a', '#7b5cd6', '#b8962e', '#3a9fb8', '#8a6a52', '#d1495b', '#5a7d2a'];
  const css = labels.map((l, i) => `[data-label=${JSON.stringify(l)}]{--lc:${PALETTE[i % PALETTE.length]}}`).join('\n');
  return <style>{css}</style>;
}
