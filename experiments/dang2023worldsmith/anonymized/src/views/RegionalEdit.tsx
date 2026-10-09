// Process 4: (r3 + r1) -> [human specify] (r8 instructions)* -> [human select] (r9 regions)*
//   -> [tool translate] (r10 region specs)* -> [model modify]~ -> (r11)* -> [human select] -> (r3_3)
import { useState } from 'react';
import type { Rect } from '../../shared/types.ts';
import { useCollection } from '../api.ts';
import { BoxCanvas, PALETTE } from '../components/BoxCanvas.tsx';
import { CandidateGrid, CountPicker } from '../components/CandidateGrid.tsx';
import { setWorking, useApp } from '../state.tsx';
import { translateRegions } from '../tools/regions.ts';
import { uid } from '../util.ts';

interface Row {
  id: string;
  text: string; // r8
  rect: Rect | null; // r9
}

export function RegionalEdit() {
  const { state, update } = useApp();
  const [rows, setRows] = useState<Row[]>([{ id: uid(), text: '', rect: null }]);
  const [active, setActive] = useState<string | null>(rows[0].id);
  const [n, setN] = useState(3);
  const gen = useCollection();
  const working = state.working!;

  const specs = translateRegions(
    rows.filter((r) => r.rect && r.text.trim()).map((r) => r.text),
    rows.filter((r) => r.rect && r.text.trim()).map((r) => r.rect!),
  );

  return (
    <div className="flow">
      <p className="hint">Write one instruction per change, then drag a rectangle on the image for the active instruction.</p>
      <div className="row top">
        <BoxCanvas
          background={working}
          size={400}
          activeId={active}
          onActivate={setActive}
          items={rows.map((r, i) => ({ id: r.id, box: r.rect, color: PALETTE[i % PALETTE.length], label: String(i + 1) }))}
          onChange={(id, box) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, rect: box } : r)))}
        />
        <div className="instructions">
          {rows.map((r, i) => (
            <div key={r.id} className={`instr ${r.id === active ? 'active' : ''}`} onClick={() => setActive(r.id)}>
              <span className="dot" style={{ background: PALETTE[i % PALETTE.length] }}>{i + 1}</span>
              <input
                value={r.text}
                placeholder="e.g. make the sky stormy"
                onChange={(e) => setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, text: e.target.value } : x)))}
              />
              <span className="muted small">{r.rect ? 'region set' : 'draw region'}</span>
              {rows.length > 1 && (
                <button className="small" onClick={(e) => { e.stopPropagation(); setRows((rs) => rs.filter((x) => x.id !== r.id)); }}>
                  ×
                </button>
              )}
            </div>
          ))}
          <button
            className="small"
            onClick={() => {
              const id = uid();
              setRows((rs) => [...rs, { id, text: '', rect: null }]);
              setActive(id);
            }}
          >
            + Add instruction
          </button>
          {specs.length > 0 && (
            <details className="spec">
              <summary>What the model receives ({specs.length} regions)</summary>
              <ul>
                {specs.map((s) => (
                  <li key={s.index}>
                    {s.instruction} — {s.location} [{s.box.x},{s.box.y},{s.box.w}×{s.box.h}]
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="row">
            <button className="primary" disabled={!specs.length || gen.busy} onClick={() => gen.run({ op: 'modifyRegions', working, prompt: state.prompt, regions: specs }, n)}>
              {gen.busy ? 'Editing…' : 'Apply regional edits'}
            </button>
            <CountPicker n={n} setN={setN} />
          </div>
        </div>
      </div>
      <CandidateGrid slots={gen.slots} onChoose={(v) => update((s) => setWorking(s, v, 'P4 regional edit'))} chosenId={state.working?.id} />
    </div>
  );
}
