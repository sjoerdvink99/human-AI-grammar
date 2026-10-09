/** P5 [human modify] on r3: reorder, hide, fade and delete layers. */
import type { Action, Canvas, Layer } from "../state";

interface Props {
  canvas: Canvas;
  selectedId: string | null;
  dispatch: React.Dispatch<Action>;
}

export default function LayersPanel({ canvas, selectedId, dispatch }: Props) {
  const commit = (layers: Layer[], select?: string | null) => dispatch({ type: "commitCanvas", canvas: { layers }, select });
  const update = (id: string, patch: Partial<Layer>) => commit(canvas.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const move = (id: string, dir: 1 | -1) => {
    const i = canvas.layers.findIndex((l) => l.id === id);
    const j = i + dir;
    if (j < 0 || j >= canvas.layers.length) return;
    const layers = canvas.layers.slice();
    [layers[i], layers[j]] = [layers[j], layers[i]];
    commit(layers);
  };

  return (
    <section className="panel">
      <h2>Layers</h2>
      {canvas.layers.length === 0 && <p className="hint">No layers yet.</p>}
      <ul className="layers">
        {[...canvas.layers].reverse().map((l) => (
          <li key={l.id} className={selectedId === l.id ? "on" : ""} onClick={() => dispatch({ type: "selectLayer", id: l.id })}>
            <img src={l.src} alt="" className="checker" />
            <span className="name" title={l.name}>
              {l.name}
            </span>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={l.opacity}
              title="Opacity"
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => update(l.id, { opacity: Number(e.target.value) })}
            />
            <button title={l.visible ? "Hide" : "Show"} onClick={(e) => (e.stopPropagation(), update(l.id, { visible: !l.visible }))}>
              {l.visible ? "◉" : "○"}
            </button>
            <button title="Bring forward" onClick={(e) => (e.stopPropagation(), move(l.id, 1))}>
              ↑
            </button>
            <button title="Send backward" onClick={(e) => (e.stopPropagation(), move(l.id, -1))}>
              ↓
            </button>
            <button
              title="Delete"
              onClick={(e) => (
                e.stopPropagation(),
                commit(
                  canvas.layers.filter((x) => x.id !== l.id),
                  selectedId === l.id ? null : selectedId,
                )
              )}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
