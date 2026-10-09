/** Inspect (r8 with r9 settings) and Plot (r49 → r50) nodes */
import type { NodeProps } from '@xyflow/react';
import { useStore } from '../../store';
import type { EvaluatedRecord, InspectData, VisData } from '../../types';
import { groupOptions } from '../../engine/group';
import { InspectControls, panelRecords, ResponseView } from '../Inspector';
import { EvalChart } from '../charts';
import { Shell } from './Shell';

function useInputRecords(id: string) {
  useStore((s) => s.records);
  useStore((s) => s.evalRuns);
  useStore((s) => s.edges);
  useStore((s) => s.nodes);
  return panelRecords(id);
}

export function InspectNode({ id, data }: NodeProps) {
  const d = data as unknown as InspectData;
  const update = useStore((s) => s.updateData);
  const set = useStore((s) => s.set);
  const records = useInputRecords(id);
  return (
    <Shell id={id} kind="inspect" label={d.label} data={data} input output={false} width={380}>
      <InspectControls records={records} value={d.settings} onChange={(settings) => update(id, { settings })} />
      <div className="inspect-body nowheel nodrag">
        <ResponseView records={records} settings={d.settings} compact />
      </div>
      {records.length > 0 && (
        <div className="row footer">
          <button className="nodrag link" onClick={() => set({ selectedNode: id, panelSettings: d.settings })}>
            open in side panel
          </button>
          <button className="nodrag link" onClick={() => set({ tableFor: id })}>
            table / CSV
          </button>
        </div>
      )}
    </Shell>
  );
}

export function VisNode({ id, data }: NodeProps) {
  const d = data as unknown as VisData;
  const update = useStore((s) => s.updateData);
  const records = useInputRecords(id).filter((r): r is EvaluatedRecord => 'eval' in r);
  const s = d.settings;
  const setS = (p: Partial<typeof s>) => update(id, { settings: { ...s, ...p } });
  const opts = groupOptions(records);
  const numeric = records.some((r) => typeof r.eval.value === 'number');
  return (
    <Shell id={id} kind="vis" label={d.label} data={data} input output={false} width={400}>
      <div className="row wrap">
        {numeric && (
          <select className="nodrag" value={s.chart} onChange={(e) => setS({ chart: e.target.value as any })}>
            <option value="bar">mean bars</option>
            <option value="strip">strip plot</option>
            <option value="histogram">histogram</option>
          </select>
        )}
        <label className="nodrag small">
          y
          <select value={s.groupBy} onChange={(e) => setS({ groupBy: e.target.value })}>
            {opts.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="nodrag small">
          color
          <select value={s.colorBy} onChange={(e) => setS({ colorBy: e.target.value })}>
            {opts.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {records.length ? (
        <div className="nodrag">
          <EvalChart records={records} groupBy={s.groupBy} chart={s.chart} colorBy={s.colorBy} width={370} />
        </div>
      ) : (
        <div className="empty">Connect an evaluator and run it.</div>
      )}
    </Shell>
  );
}
