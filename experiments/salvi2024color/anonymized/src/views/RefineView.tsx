import { useMemo, useState } from 'react';
import { ConstraintEditor } from '../components/ConstraintEditor';
import { DataTable } from '../components/DataTable';
import { Legend, ScatterPlot } from '../components/ScatterPlot';
import {
  PATTERNS,
  applyConstraints,
  applyRegion,
  editsToConstraints,
  generatePatternCandidates,
  patternToConstraint,
} from '../engine/constraints';
import { round } from '../engine/generate';
import type { Bounds, Cell, PatternCandidate, RegionSelection, Table } from '../engine/types';
import type { AppState } from '../state';

/** Processes 4 and 5: refine the working dataset r7 / plot r8 by region patterns or direct edits. */
export function RefineView({ app, goExplore }: { app: AppState; goExplore: () => void }) {
  const { spec, constraints, setConstraints, working, setWorking } = app;
  const [mode, setMode] = useState<'region' | 'drag'>('region');
  // r9
  const [region, setRegion] = useState<RegionSelection | null>(null);
  // r10*
  const [candidates, setCandidates] = useState<PatternCandidate[] | null>(null);
  const [lastEdited, setLastEdited] = useState<number | null>(null);

  const current = working[working.length - 1];
  const table = current?.table;
  const pinned = useMemo(
    () => new Set(constraints.filter((c) => c.kind === 'pin').map((c) => (c.kind === 'pin' ? `${c.row}:${c.column}` : ''))),
    [constraints],
  );

  if (!table) {
    return (
      <section className="panel">
        <div className="empty">
          No working dataset yet. <button className="link" onClick={goExplore}>Pick a variant first.</button>
        </div>
      </section>
    );
  }

  const push = (t: Table, cs: typeof constraints, note: string) => {
    setConstraints(cs);
    setWorking([...working, { table: t, constraints: cs, note }]);
  };

  // P4 [human select] → r9, then [tool generate] → r10*
  const onBrush = (b: Bounds) => {
    const sel: RegionSelection = { x: spec.plot.x, y: spec.plot.y, bounds: b };
    setRegion(sel);
    setCandidates(generatePatternCandidates(table, sel, spec, spec.seed + working.length));
  };

  // P4 [human select] → r11, [tool translate] → r2_3, [tool modify] → r7_2, r8_2
  const choose = (cand: PatternCandidate) => {
    if (!region) return;
    const c = patternToConstraint(region, cand, spec.seed + working.length);
    const cs = [...constraints, c];
    const t = applyConstraints(applyRegion(table, c, spec), cs, spec);
    push(t, cs, `${cand.pattern} in region`);
    setRegion(null);
    setCandidates(null);
  };

  // P5 [human modify] → r7_3, [tool translate] → r2_4, [tool modify] → r7_4, r8_3
  const editCells = (edits: { row: number; column: string; value: Cell }[]) => {
    const edited: Table = { columns: table.columns, rows: table.rows.map((r) => ({ ...r })) };
    for (const e of edits) edited.rows[e.row][e.column] = e.value;
    const cs = editsToConstraints(table, edited, constraints, spec);
    const t = applyConstraints(edited, cs, spec);
    setLastEdited(edits[0]?.row ?? null);
    push(t, cs, `edited row ${edits[0].row + 1}`);
  };

  const undo = () => {
    if (working.length < 2) return;
    const prev = working.slice(0, -1);
    setWorking(prev);
    setConstraints(prev[prev.length - 1].constraints);
  };

  const derived = constraints.filter((c) => c.source !== 'user');
  const label = (p: string) => PATTERNS.find((x) => x.pattern === p)?.label ?? p;

  return (
    <div className="two-col wide-left">
      <section className="panel">
        <h2>
          Working dataset plot <span className="id">r8</span>
          <span className="muted small"> — version {working.length}</span>
        </h2>
        <div className="buttons">
          <div className="segmented" role="group" aria-label="interaction mode">
            <button className={mode === 'region' ? 'on' : ''} onClick={() => setMode('region')}>Select region</button>
            <button className={mode === 'drag' ? 'on' : ''} onClick={() => { setMode('drag'); setRegion(null); setCandidates(null); }}>Drag points</button>
          </div>
          <button onClick={undo} disabled={working.length < 2}>Undo ({current.note})</button>
        </div>
        <p className="muted small">
          {mode === 'region'
            ? 'Drag a rectangle on the plot to select a region; then choose a pattern for it.'
            : 'Drag any point to move it; the change is pinned as a constraint.'}
        </p>
        <ScatterPlot
          table={table}
          spec={spec}
          onBrush={mode === 'region' ? onBrush : undefined}
          onDragPoint={
            mode === 'drag'
              ? (row, x, y) => editCells([{ row, column: spec.plot.x, value: round(x) }, { row, column: spec.plot.y, value: round(y) }])
              : undefined
          }
          region={region?.bounds}
          highlightRows={lastEdited !== null ? new Set([lastEdited]) : undefined}
        />
        <Legend spec={spec} />

        {candidates && region && (
          <>
            <h3>
              Patterns for the selected region <span className="id">r10*</span>
              <button className="link" onClick={() => { setRegion(null); setCandidates(null); }}>cancel</button>
            </h3>
            <div className="gallery small-gallery">
              {candidates.map((c) => (
                <button key={c.pattern} className="thumb candidate" onClick={() => choose(c)} title={`Apply ${label(c.pattern)}`}>
                  <ScatterPlot table={c.preview} spec={spec} width={170} height={130} compact region={region.bounds} />
                  <span>{label(c.pattern)}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </section>

      <section className="panel">
        <h2>Derived constraints <span className="id">r2_3 / r2_4</span></h2>
        <ConstraintEditor spec={spec} constraints={derived} onChange={() => {}} readOnly />
        <h2>Working dataset <span className="id">r7</span></h2>
        <p className="muted small">Edit any cell; edited cells are pinned (highlighted) and values are kept within the column's range.</p>
        <DataTable
          table={table}
          spec={spec}
          pageSize={15}
          pinned={pinned}
          highlightRow={lastEdited}
          onEditCell={(row, column, value) => editCells([{ row, column, value }])}
        />
      </section>
    </div>
  );
}
