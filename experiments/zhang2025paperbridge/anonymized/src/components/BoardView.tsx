// Process 9: r17_1 + r17_2 + r17_3 → [human select] r21* → [tool_3 compose] r22
import { api, download, svgToDataUrl, svgToPng } from '../api.ts';
import type { AppState } from '../state.ts';
import { Panel, Status, SvgView, useTask } from './common.tsx';

interface Props {
  state: AppState;
  patch: (p: Partial<AppState>) => void;
}

export function BoardView({ state, patch }: Props) {
  const task = useTask();
  const visuals = [
    { id: 'r17_1', label: 'Idea card', svg: state.ideaVisual.composed },
    { id: 'r17_2', label: 'Concept card', svg: state.conceptVisual.composed },
    { id: 'r17_3', label: 'Copy card', svg: state.copyVisual },
  ];
  const available = visuals.filter((v) => v.svg);
  const selected = state.boardSelection.filter((id) => available.some((v) => v.id === id));

  function toggle(id: string) {
    patch({ boardSelection: selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id] });
  }

  async function compose() {
    const chosen = selected.map((id) => available.find((v) => v.id === id)!.svg!);
    const out = await task.run('Composing board (tool_3 compose)…', () =>
      api<{ svg: string }>('compose/board', { visuals: chosen, title: state.boardTitle }),
    );
    if (out) patch({ board: out.svg });
  }

  return (
    <div>
      <h2>5 · Board</h2>
      {available.length === 0 ? (
        <p className="muted">Create visuals in step 4 first.</p>
      ) : (
        <>
          <Panel title="Select visuals for the board" tag="r21 selection">
            <div className="gallery">
              {available.map((v) => (
                <button key={v.id} className={`thumb ${selected.includes(v.id) ? 'on' : ''}`} aria-pressed={selected.includes(v.id)} onClick={() => toggle(v.id)}>
                  <SvgView svg={v.svg!} alt={v.label} />
                  <span>
                    {selected.includes(v.id) ? `✓ #${selected.indexOf(v.id) + 1}` : '○'} {v.label} <span className="tag">{v.id}</span>
                  </span>
                </button>
              ))}
            </div>
            <div className="row">
              <input value={state.boardTitle} placeholder="Board title" onChange={(e) => patch({ boardTitle: e.target.value })} />
              <button className="primary" disabled={selected.length === 0 || !!task.busy} onClick={compose}>
                Compose board
              </button>
            </div>
            <Status busy={task.busy} error={task.error} />
          </Panel>
        </>
      )}
      {state.board && (
        <Panel title="Board" tag="r22 artifact">
          <SvgView svg={state.board} alt="board" className="board" />
          <div className="row">
            <button onClick={() => download('board.svg', svgToDataUrl(state.board!))}>Download SVG</button>
            <button onClick={async () => download('board.png', await svgToPng(state.board!))}>Download PNG</button>
          </div>
        </Panel>
      )}
    </div>
  );
}
