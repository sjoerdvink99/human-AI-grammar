// Pipeline inspector: every formal intermediate (r8–r12, r16–r20, r30, r32, r35) is inspectable.
import { useState } from 'react';
import { useApp } from '../store';
import type { PipelineRun } from '../pipeline';
import { Code } from './Code';

function RunTabs({ run, ids }: { run: PipelineRun; ids: [string, string, string, string, string] }) {
  const tab = useApp((s) => s.inspector);
  const [program, sol, vl, exe, cost] = ids;
  if (tab === program) return <Code text={run.program} maxHeight={320} />;
  if (tab === sol) return <Code text={run.solutions.map((s) => `% ${s.id}\n${s.facts}`).join('\n\n')} maxHeight={320} />;
  if (tab === vl) return <Code text={run.vlTexts.map((t, i) => `% ${run.solutions[i].id}\n${t}`).join('\n\n')} maxHeight={320} />;
  if (tab === exe || tab === cost) {
    const costById = new Map(run.executed.map((c, i) => [c.id, run.costs[i]]));
    const selected = new Set(run.selected.map((c) => c.id));
    return (
      <div className="table-scroll" style={{ maxHeight: 320 }}>
        <table className="data">
          <thead>
            <tr>
              <th>id</th>
              <th>mark</th>
              <th>encodings</th>
              <th>marks drawn</th>
              <th>violations</th>
              <th>static</th>
              <th>cost ({cost})</th>
              <th>selected</th>
            </tr>
          </thead>
          <tbody>
            {run.executed.map((c) => (
              <tr key={c.id} className={selected.has(c.id) ? 'sel' : ''}>
                <td>{c.id}</td>
                <td>{c.solution.mark}</td>
                <td>{c.solution.encodings.map((e) => `${e.channel}:${e.aggregate !== 'none' ? e.aggregate + ' ' : ''}${e.bin ? 'bin ' : ''}${e.field}`).join(', ')}</td>
                <td>{c.stats.markCount}</td>
                <td>{Object.entries(c.violations).filter(([, n]) => n).map(([k, n]) => `${k}${n! > 1 ? '×' + n : ''}`).join(', ')}</td>
                <td>{c.solution.staticCost}</td>
                <td>
                  <span className="bar" style={{ width: Math.min(120, costById.get(c.id)! * 4) }} /> {costById.get(c.id)}
                </td>
                <td>{selected.has(c.id) ? '✓' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return null;
}

export function Inspector() {
  const { recommend, related, r30_script, r32_adjustments, r35_features, inspector, setInspector } = useApp();
  const [open, setOpen] = useState(true);
  const tabs: [string, string, boolean][] = [
    ['r8', 'r8 program', !!recommend],
    ['r9', 'r9* answer sets', !!recommend],
    ['r10', 'r10* Vega-Lite', !!recommend],
    ['r11', 'r11* executed · r12* costs', !!recommend],
    ['r16', 'r16 anchored program', !!related],
    ['r17', 'r17*', !!related],
    ['r18', 'r18*', !!related],
    ['r19', 'r19* · r20*', !!related],
    ['r30', 'r30 edit', !!r30_script],
    ['r32', 'r32* adjustments', !!r32_adjustments],
    ['r35', 'r35* features', !!r35_features],
  ];
  if (!recommend) return null;
  return (
    <section className={`inspector ${open ? 'open' : ''}`}>
      <div className="tabs">
        <button className="ghost" onClick={() => setOpen(!open)}>
          {open ? '▾' : '▸'} Pipeline inspector
        </button>
        {tabs.map(([id, label, enabled]) => (
          <button key={id} className={`tab ${inspector === id ? 'on' : ''}`} disabled={!enabled} onClick={() => (setInspector(id), setOpen(true))}>
            {label}
          </button>
        ))}
      </div>
      {open && (
        <div className="tab-body">
          {recommend && <RunTabs run={recommend} ids={['r8', 'r9', 'r10', 'r11', 'r12']} />}
          {related && <RunTabs run={related} ids={['r16', 'r17', 'r18', 'r19', 'r20']} />}
          {inspector === 'r30' && r30_script && <Code text={r30_script} />}
          {inspector === 'r32' && r32_adjustments && <Code text={r32_adjustments.adjustments.map((a) => a.script).join('\n\n')} maxHeight={320} />}
          {inspector === 'r35' && r35_features && <Code text={r35_features.join('\n\n')} />}
        </div>
      )}
    </section>
  );
}
