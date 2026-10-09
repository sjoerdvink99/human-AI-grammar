// Process 6: [human specify] edit_request + propagation_controls on the active artboard.
import { useState } from 'react';
import { useStore } from '../state/store';
import type { ChartType, EditRequest, LegendOrient } from '../types';
import { FormalRule } from './FormalRule';

export function EditPanel() {
  const ab = useStore((s) => s.artboards.find((a) => a.id === s.activeId));
  const artboards = useStore((s) => s.artboards);
  const propagate = useStore((s) => s.propagate);
  const setPropagate = useStore((s) => s.setPropagate);
  const toggleLock = useStore((s) => s.toggleLock);
  const manualEdit = useStore((s) => s.manualEdit);
  const editLog = useStore((s) => s.editLog);
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  if (!ab) return null;
  const d = ab.design;
  const edit = (target: string, property: string, value: unknown) => manualEdit({ target, property, value } as EditRequest);
  const others = artboards.filter((a) => a.id !== ab.id);
  const nameOf = (id: string) => artboards.find((a) => a.id === id)?.name ?? id;

  return (
    <section className="panel">
      <h3>
        Edit <span className="muted">· {ab.name}</span>
      </h3>

      <div className="propagation">
        <label className="check">
          <input type="checkbox" checked={propagate} onChange={(e) => setPropagate(e.target.checked)} />
          Propagate edits to unlocked artboards
        </label>
        {propagate && others.length > 0 && (
          <div className="lock-list">
            {others.map((o) => (
              <button key={o.id} className={`chip ${o.locked ? 'off' : 'on'}`} onClick={() => toggleLock(o.id)} title="Toggle lock">
                {o.locked ? '🔒 ' : '✓ '}{o.name}
              </button>
            ))}
          </div>
        )}
      </div>

      <h4>Marks</h4>
      <div className="seg">
        {(['bar', 'line', 'area', 'point'] as ChartType[]).map((t) => (
          <button key={t} className={d.chartType === t ? 'on' : ''} onClick={() => edit('mark', 'type', t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="row">
        <button className="btn small" onClick={() => edit('axes', 'transpose', true)}>
          ⇄ Transpose
        </button>
        <label className="check">
          <input type="checkbox" checked={d.directLabels} onChange={(e) => edit('mark.label', 'visible', e.target.checked)} />
          Direct labels
        </label>
        <label className="check">
          <input type="checkbox" checked={d.tooltip} onChange={(e) => edit('tooltip', 'visible', e.target.checked)} />
          Tooltips
        </label>
      </div>
      {d.chartType === 'line' && (
        <label className="check">
          <input type="checkbox" checked={d.mark.points} onChange={(e) => edit('mark', 'points', e.target.checked)} />
          Point markers
        </label>
      )}
      <label>
        Mark size {d.mark.size ?? 'auto'}
        <input type="range" min={0} max={400} step={10} value={d.mark.size ?? 0} onChange={(e) => edit('mark', 'size', Number(e.target.value) || null)} />
      </label>
      {d.x.type !== 'temporal' && d.x.type !== 'quantitative' && (
        <label>
          Show top N categories
          <select value={d.dataFilter.topN ?? ''} onChange={(e) => edit('data', 'topN', e.target.value ? Number(e.target.value) : null)}>
            <option value="">all</option>
            {[3, 5, 8, 10, 15].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      )}

      <h4>Title</h4>
      <div className="row">
        <input
          value={titleDraft ?? d.title.text}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={() => {
            if (titleDraft !== null && titleDraft !== d.title.text) edit('title', 'text', titleDraft);
            setTitleDraft(null);
          }}
        />
        <label className="check">
          <input type="checkbox" checked={d.title.visible} onChange={(e) => edit('title', 'visible', e.target.checked)} />
          show
        </label>
      </div>
      <div className="row">
        <label>
          Size
          <input type="number" min={8} max={32} value={d.title.fontSize} onChange={(e) => edit('title', 'fontSize', Number(e.target.value))} />
        </label>
        <label>
          Align
          <select value={d.title.anchor} onChange={(e) => edit('title', 'anchor', e.target.value)}>
            <option value="start">left</option>
            <option value="middle">center</option>
          </select>
        </label>
      </div>

      <h4>Axes</h4>
      <div className="row">
        <label>
          Category label angle
          <select value={d.axisX.labelAngle} onChange={(e) => edit('axis.x.labels', 'angle', Number(e.target.value))}>
            {[0, -45, -90].map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <label>
          Label limit (px)
          <input type="number" min={0} step={10} value={d.axisX.labelLimit} onChange={(e) => edit('axis.x.labels', 'limit', Number(e.target.value))} />
        </label>
      </div>
      <div className="row">
        <label>
          Label size
          <input type="number" min={6} max={18} value={d.axisX.labelFontSize} onChange={(e) => edit('axis.*.labels', 'fontSize', Number(e.target.value))} />
        </label>
        <label>
          Value ticks
          <select value={d.axisY.tickCount ?? ''} onChange={(e) => edit('axis.y', 'tickCount', e.target.value ? Number(e.target.value) : null)}>
            <option value="">auto</option>
            {[2, 3, 4, 5, 8].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="row wrap">
        <label className="check">
          <input type="checkbox" checked={d.axisX.visible} onChange={(e) => edit('axis.x', 'visible', e.target.checked)} />
          category axis
        </label>
        <label className="check">
          <input type="checkbox" checked={d.axisY.visible} onChange={(e) => edit('axis.y', 'visible', e.target.checked)} />
          value axis
        </label>
        <label className="check">
          <input type="checkbox" checked={d.axisY.grid} onChange={(e) => edit('axis.y.grid', 'visible', e.target.checked)} />
          gridlines
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={d.axisX.titleVisible && d.axisY.titleVisible}
            onChange={(e) => edit('axis.*.title', 'visible', e.target.checked)}
          />
          axis titles
        </label>
      </div>

      {d.color && (
        <>
          <h4>Legend</h4>
          <div className="row">
            <label className="check">
              <input type="checkbox" checked={d.legend.visible} onChange={(e) => edit('legend', 'visible', e.target.checked)} />
              show
            </label>
            <select value={d.legend.orient} onChange={(e) => edit('legend', 'orient', e.target.value as LegendOrient)}>
              {['right', 'top', 'bottom', 'left'].map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </div>
        </>
      )}

      {d.annotations.length > 0 && <h4>Annotations</h4>}
      {d.annotations.map((a) => (
        <div key={a.id} className="annotation-edit">
          <div className="row">
            <strong>{a.text.slice(0, 24)}</strong>
            <span className="muted">@ {a.x}</span>
          </div>
          <div className="row wrap">
            <label className="check">
              <input type="checkbox" checked={a.visible} onChange={(e) => edit(`annotation#${a.id}`, 'visible', e.target.checked)} />
              show
            </label>
            <label className="check">
              <input type="checkbox" checked={a.connector} onChange={(e) => edit(`annotation#${a.id}.connector`, 'visible', e.target.checked)} />
              connector
            </label>
            <label>
              size
              <input type="number" min={7} max={24} value={a.fontSize} onChange={(e) => edit(`annotation#${a.id}`, 'fontSize', Number(e.target.value))} />
            </label>
          </div>
          <div className="row">
            <label>
              dx
              <input type="number" step={5} value={a.dx} onChange={(e) => edit(`annotation#${a.id}`, 'offset', { dx: Number(e.target.value), dy: a.dy })} />
            </label>
            <label>
              dy
              <input type="number" step={5} value={a.dy} onChange={(e) => edit(`annotation#${a.id}`, 'offset', { dx: a.dx, dy: Number(e.target.value) })} />
            </label>
          </div>
        </div>
      ))}

      {editLog.length > 0 && (
        <>
          <h4>Edit rules</h4>
          <ul className="edit-log">
            {editLog.slice(0, 8).map((e) => (
              <li key={e.at + JSON.stringify(e.rule)}>
                <FormalRule rule={e.rule} />
                <span className="muted">
                  {e.source === 'quick-edit' ? 'quick edit → ' : '→ '}
                  {e.artboards.map(nameOf).join(', ') || 'no change'}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
