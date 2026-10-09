import { useEffect, useState } from 'react';
import { useStore, type NodeDataMap } from '../store';
import { dimensionsOf, evaluatorsOf, groupValue, plotRows, quartiles, type PlotRow } from '../engine/plot';
import { Plot } from '../components/Plot';
import type { PlotSettings, ResponseRecord } from '../types';
import { Shell, useNodeData } from './Shell';

const MAX_SNAPSHOTS = 10;

/**
 * *_plot (evaluation_plot, code_evaluation_plot, llm_score_plot, ground_truth_plot, value_plot,
 * refinement_plot) with value_plot_settings; keeps earlier runs so a refined flow can be compared
 * with evaluation_plot_1 (process 10); clicking a row opens evaluated_response_view and lets the user
 * select a configuration (process 13).
 */
export function VisNode({ id }: { id: string }) {
  const [data, update] = useNodeData<NodeDataMap['vis']>(id);
  const source = useStore((s) => s.edges.find((e) => e.target === id && e.targetHandle === 'responses')?.source);
  const output = useStore((s) => (source ? s.outputs[source] : undefined));
  const setSelectedConfiguration = useStore((s) => s.setSelectedConfiguration);
  const [selected, setSelected] = useState<string>('');
  const responses = output?.responses ?? [];
  const evaluators = evaluatorsOf(responses);
  const evaluator = evaluators.find((e) => e.key === data.settings.evaluator) ?? evaluators[evaluators.length - 1];
  const dims = dimensionsOf(responses);
  const setSettings = (p: Partial<PlotSettings>) => update({ settings: { ...data.settings, ...p } });

  // keep each distinct evaluated run as a snapshot (evaluation_plot_1 stays available after refinement)
  useEffect(() => {
    if (!output || evaluators.length === 0) return;
    const snaps = useStore.getState().nodes.find((n) => n.id === id)?.data.snapshots as NodeDataMap['vis']['snapshots'];
    if (snaps.some((s) => s.runId === output.runId)) return;
    const n = snaps.length ? Number(snaps[snaps.length - 1].label.match(/\d+/)?.[0] ?? snaps.length) + 1 : 1;
    const snap = { runId: output.runId, label: `Run ${n}`, at: Date.now(), responses: output.responses };
    update({ snapshots: [...snaps, snap].slice(-MAX_SNAPSHOTS) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [output?.runId]);

  const current = data.snapshots.find((s) => s.runId === output?.runId);
  const earlier = data.snapshots.find((s) => s.runId === data.compareWith && s.runId !== output?.runId);
  const key = evaluator?.key ?? '';
  const rows = key ? plotRows(responses, key, data.settings.groupBy, data.settings.colorBy) : [];
  const earlierRows = earlier && key ? plotRows(earlier.responses, key, data.settings.groupBy, data.settings.colorBy) : [];
  const allValues = [...rows, ...earlierRows].flatMap((r) => r.values);
  const domain: [number, number] | undefined = allValues.length ? [Math.min(...allValues), Math.max(...allValues)] : undefined;
  const selectedRow = rows.find((r) => r.key === selected);

  const selectConfiguration = (row: PlotRow) => {
    const config: Record<string, string> = {};
    for (const by of [data.settings.groupBy, data.settings.colorBy]) {
      if (!by || by === 'model') continue;
      config[by] = groupValue(row.responses[0], by);
    }
    // other variables that are constant across the group are part of the configuration too
    for (const v of Object.keys(row.responses[0].vars)) {
      const vals = new Set(row.responses.map((r) => r.vars[v]));
      if (vals.size === 1) config[v] = row.responses[0].vars[v];
    }
    const models = new Set(row.responses.map((r) => r.model));
    const q = quartiles(row.values);
    setSelectedConfiguration({
      model: models.size === 1 ? [...models][0] : undefined,
      vars: config,
      evaluator: evaluator!.label,
      nResponses: row.responses.length,
      summary: row.kind === 'categorical' ? `${Math.round(q.mean * 100)}% passed` : `mean ${q.mean.toFixed(2)}, median ${q.median}`,
    });
  };

  return (
    <Shell id={id} type="vis" width={earlier ? 960 : 460} inputs={[{ id: 'responses', label: 'evaluated responses' }]}>
      {!output ? (
        <div className="muted small">Connect an evaluator and run it.</div>
      ) : evaluators.length === 0 ? (
        <div className="muted small">The connected responses have not been evaluated yet.</div>
      ) : (
        <>
          <div className="settings row nodrag">
            <label>
              <span className="muted">Score</span>
              <select value={key} onChange={(e) => setSettings({ evaluator: e.target.value })}>
                {evaluators.map((e) => (
                  <option key={e.key} value={e.key}>
                    {e.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="muted">Group by</span>
              <select value={data.settings.groupBy} onChange={(e) => setSettings({ groupBy: e.target.value })}>
                <option value="">(none)</option>
                {dims.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="muted">Split by</span>
              <select value={data.settings.colorBy} onChange={(e) => setSettings({ colorBy: e.target.value })}>
                <option value="">(none)</option>
                {dims.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="muted">Compare with</span>
              <select value={earlier ? data.compareWith : ''} onChange={(e) => update({ compareWith: e.target.value })}>
                <option value="">(no earlier run)</option>
                {data.snapshots
                  .filter((s) => s.runId !== output.runId)
                  .map((s) => (
                    <option key={s.runId} value={s.runId}>
                      {s.label} · {new Date(s.at).toLocaleTimeString()}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <div className="plots nodrag">
            {earlier && <Plot title={`${earlier.label} (earlier)`} rows={earlierRows} domain={domain} />}
            <Plot
              title={earlier ? `${current?.label ?? 'Current'} (current)` : undefined}
              rows={rows}
              domain={domain}
              selectedKey={selected}
              onSelect={(r) => setSelected(r.key === selected ? '' : r.key)}
            />
          </div>
          <div className="muted small">Click a row to see its responses and select that configuration.</div>
          {selectedRow && (
            <GroupResponses
              row={selectedRow}
              evaluator={key}
              onSelect={() => selectConfiguration(selectedRow)}
            />
          )}
        </>
      )}
    </Shell>
  );
}

/** evaluated_response_view: the responses behind one plotted group */
function GroupResponses({ row, evaluator, onSelect }: { row: PlotRow; evaluator: string; onSelect: () => void }) {
  return (
    <div className="group-view nodrag nowheel">
      <div className="preview-head">
        <strong>
          {row.group}
          {row.sub ? ` · ${row.sub}` : ''}
        </strong>
        <button className="run-btn" onClick={onSelect}>
          ✓ Select this configuration
        </button>
      </div>
      {row.responses.map((r: ResponseRecord) => {
        const v = r.evals[evaluator]?.value;
        return (
          <div className="preview-item" key={r.id}>
            <span className={`badge ${v === true ? 'pass' : v === false ? 'fail' : ''}`}>{v === null || v === undefined ? '—' : String(v)}</span>
            <span className="badge">{r.model}</span> {r.text.slice(0, 220)}
          </div>
        );
      })}
    </div>
  );
}
