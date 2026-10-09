// r4_1 / r4_2 image sets. Checkboxes = r27 selection (P6). Label menus = P7 (human modify labels).
import { useMemo, useState } from 'react';
import { GeneratedImage, OTHER_VALUE } from '../../shared/types';
import { svgUri } from '../api';
import { correctLabel, generateSlot } from '../pipelines';
import { currentGraph, setState, useStore } from '../store';

export function Gallery() {
  const sets = useStore((s) => s.sets);
  const slots = useStore((s) => s.slots);
  const activeSet = useStore((s) => s.activeSet);
  const graph = useStore(currentGraph);
  const focusId = useStore((s) => s.focusDimensionId);
  const labels = useStore((s) => s.labels);
  const subset = useStore((s) => s.subset);
  const sample = useStore((s) => s.sample);
  const evidence = useStore((s) => s.hoverEvidence);
  const [zoom, setZoom] = useState<GeneratedImage | null>(null);
  const [compare, setCompare] = useState(false);

  const focus = graph?.dimensions.find((d) => d.id === focusId) ?? null;
  const shown = compare ? sets : sets.filter((s) => s.id === activeSet).slice(0, 1);
  const set = shown[0];

  const toggle = (id: string) =>
    setState((s) => ({ subset: s.subset.includes(id) ? s.subset.filter((x) => x !== id) : [...s.subset, id] }));

  if (!sets.length)
    return (
      <div className="empty">
        <h2>No images yet</h2>
        <p className="muted">
          Write a prompt and generate a set of images. System X then maps the dimensions they vary along, so you can see which
          choices the generator makes for you.
        </p>
      </div>
    );

  return (
    <div className="gallery-wrap">
      <div className="gallery-head">
        <div className="set-tabs">
          {sets.map((s, i) => (
            <button
              key={s.id}
              className={!compare && activeSet === s.id ? 'tab active' : 'tab'}
              onClick={() => {
                setCompare(false);
                setState({ activeSet: s.id });
              }}
            >
              Set {i + 1} <span className="muted small">({s.images.length})</span>
            </button>
          ))}
          {sets.length > 1 && (
            <button className={compare ? 'tab active' : 'tab'} onClick={() => setCompare(true)}>
              Side by side
            </button>
          )}
        </div>
        <div className="gallery-tools">
          {focus ? (
            <span className="small">
              Labels: <strong>{focus.name}</strong>
            </span>
          ) : (
            <span className="muted small">Pick a dimension in the graph to see labels</span>
          )}
          <span className="small muted">{subset.length} selected</span>
          {subset.length > 0 && (
            <button className="link" onClick={() => setState({ subset: [] })}>
              clear
            </button>
          )}
        </div>
      </div>
      {!compare && set && <p className="set-prompt">“{set.prompt}” · {set.model}</p>}
      <div className={compare ? 'compare' : ''}>
        {shown.map((s) => (
          <div key={s.id}>
            {compare && <p className="set-prompt">“{s.prompt}”</p>}
            <div className="grid">
              {(slots[s.id] ?? []).map((status, idx) => {
                const id = `${s.id}-${idx + 1}`;
                const im = s.images.find((x) => x.id === id);
                if (!im)
                  return (
                    <div key={id} className={`card-img placeholder ${status}`}>
                      {status === 'failed' ? (
                        <>
                          <span className="small">Generation failed</span>
                          <button className="small" onClick={() => generateSlot(s.id, idx)}>
                            Retry
                          </button>
                        </>
                      ) : (
                        <span className="spinner" />
                      )}
                    </div>
                  );
                const label = focus ? labels[focus.id]?.[im.id] : undefined;
                const selected = subset.includes(im.id);
                return (
                  <div
                    key={id}
                    className={`card-img ${selected ? 'selected' : ''} ${evidence.includes(im.id) ? 'evidence' : ''}`}
                  >
                    <img src={svgUri(im.svg)} alt={`Generated image ${im.id}`} onClick={() => setZoom(im)} />
                    <div className="card-meta">
                      <label className="check" title="Select for subset analysis">
                        <input type="checkbox" checked={selected} onChange={() => toggle(im.id)} />
                        <span className="small">{im.id}</span>
                      </label>
                      {sample.includes(im.id) && (
                        <span className="tag" title="Sampled for concept extraction (r5)">
                          sampled
                        </span>
                      )}
                    </div>
                    {focus && label && (
                      <select
                        className={`label-select ${label.source}`}
                        value={label.value}
                        title={label.source === 'human' ? 'Corrected by you' : 'Assigned by the classifier — change to correct'}
                        onChange={(e) => correctLabel(focus.id, im.id, e.target.value)}
                      >
                        {[...focus.values.map((v) => v.name), OTHER_VALUE].map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                        {!focus.values.some((v) => v.name === label.value) && label.value !== OTHER_VALUE && (
                          <option value={label.value}>{label.value} (removed)</option>
                        )}
                      </select>
                    )}
                    {focus && !label && <div className="muted small unl">not labelled</div>}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {zoom && <Zoom image={zoom} onClose={() => setZoom(null)} />}
    </div>
  );
}

function Zoom({ image, onClose }: { image: GeneratedImage; onClose: () => void }) {
  const graph = useStore(currentGraph);
  const labels = useStore((s) => s.labels);
  const rows = useMemo(() => graph?.dimensions ?? [], [graph]);
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-body" onClick={(e) => e.stopPropagation()}>
        <img src={svgUri(image.svg)} alt={image.id} />
        <div>
          <div className="card-head">
            <h2>{image.id}</h2>
            <button className="ghost" onClick={onClose}>
              Close
            </button>
          </div>
          <table className="labels">
            <tbody>
              {rows.map((d) => {
                const l = labels[d.id]?.[image.id];
                return (
                  <tr key={d.id}>
                    <th>{d.name}</th>
                    <td>
                      <select
                        className={l ? `label-select ${l.source}` : 'label-select'}
                        value={l?.value ?? ''}
                        onChange={(e) => correctLabel(d.id, image.id, e.target.value)}
                      >
                        {!l && <option value="">—</option>}
                        {[...d.values.map((v) => v.name), OTHER_VALUE].map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="muted small">Blue labels come from the classifier; green ones were set by you.</p>
        </div>
      </div>
    </div>
  );
}
