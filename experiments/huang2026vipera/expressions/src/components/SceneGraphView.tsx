// scene_graph: artifact graph, shown as an outline tree. P6 [human modify] edits criterion nodes in place.
import { useState } from 'react';
import { useApp } from '../store';
import { editCriterion } from '../actions';
import type { Criterion } from '../../shared/types';
import { UNCLEAR } from '../../shared/types';
import { OpStatus } from './common';

export function SceneGraphView({ onPickAttribute }: { onPickAttribute: (entity: string, attribute: string, values: string[]) => void }) {
  const g = useApp((s) => s.project.sceneGraph);
  const historyLen = useApp((s) => s.project.sceneGraphHistory.length);
  const criteria = useApp((s) => s.project.criteria);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  if (!g) return <div className="panel"><h2>Scene graph</h2><OpStatus op="p1" /><p className="muted">Appears after images are analysed.</p></div>;
  return (
    <div className="panel">
      <h2>Scene graph <small className="muted">v{g.version} · {historyLen} versions</small></h2>
      <ul className="tree">
        <li>
          <span className="node root">images</span>
          <ul>
            {g.prompts.map((p) => <li key={p.set}><span className={`node prompt`}><span className={`dot ${p.set}`} /> prompt: {p.text}</span></li>)}
            {g.entities.map((e) => {
              const isOpen = open[e.name] ?? true;
              return (
                <li key={e.name}>
                  <button className="node entity" onClick={() => setOpen({ ...open, [e.name]: !isOpen })}>
                    {isOpen ? '▾' : '▸'} {e.name} {e.count > 0 && <small className="muted">×{e.count}</small>}
                  </button>
                  {isOpen && (
                    <ul>
                      {e.attributes.map((a) => {
                        const crit = a.criterionId ? criteria.find((c) => c.id === a.criterionId) : undefined;
                        if (crit) return <li key={a.name}><CriterionNode c={crit} /></li>;
                        return (
                          <li key={a.name}>
                            <button className="node attribute" title="Use as an auditing criterion" onClick={() => onPickAttribute(e.name, a.name, a.values.map((v) => v.value))}>
                              {a.name}
                            </button>
                            <span className="values">{a.values.map((v) => <span key={v.value} className="value">{v.value}{v.count > 1 && <small>×{v.count}</small>}</span>)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </li>
      </ul>
      <OpStatus op="p6" />
    </div>
  );
}

function CriterionNode({ c }: { c: Criterion }) {
  const [editing, setEditing] = useState(false);
  const [opts, setOpts] = useState('');
  const [desc, setDesc] = useState('');
  const start = () => { setOpts(c.options.filter((o) => o !== UNCLEAR).join(', ')); setDesc(c.description); setEditing(true); };
  return (
    <div className={`criterion-node ${c.source}`}>
      <span className="node attribute crit" title="Auditing criterion">◆ {c.attribute}</span>
      {!editing && <>
        <span className="values">{c.options.map((o) => <span key={o} className="value opt">{o}</span>)}</span>
        <button className="link" onClick={start}>edit</button>
      </>}
      {editing && (
        <div className="inline-edit">
          <input value={opts} onChange={(e) => setOpts(e.target.value)} aria-label="Options (comma separated)" />
          <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Description (optional)" />
          <button onClick={() => { editCriterion(c.id, opts.split(','), desc); setEditing(false); }}>Save</button>
          <button className="link" onClick={() => setEditing(false)}>Cancel</button>
        </div>
      )}
    </div>
  );
}
