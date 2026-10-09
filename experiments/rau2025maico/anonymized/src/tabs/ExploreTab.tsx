// P2: r3_2 -> [tool extract] r4 -> [tool match] r5 -> [tool translate] r6 -> [human specify] r7
//     -> [tool translate] r8 -> [human select] r9 -> [tool translate] r10 -> [human select] r11 -> [tool execute] r12
import { useMemo, useState } from 'react';
import { NUMERIC_FEATURES, type ScatterSpec } from '../../shared/types.ts';
import { extractFeatures } from '../../shared/features.ts';
import { matchVariants } from '../../shared/similarity.ts';
import { project } from '../../shared/projection.ts';
import { diffLines } from '../../shared/diff.ts';
import { execute } from '../api.ts';
import { Code } from '../components/Code.tsx';
import { CAT, Scatter, seqColor, type ScatterDatum } from '../components/Scatter.tsx';
import { RunsTable } from '../components/RunsTable.tsx';
import { type AppState, currentVariants } from '../state.ts';

interface Props {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
  onReseed: (runId: string) => void;
}

export function ExploreTab({ state, setState, onReseed }: Props) {
  const variants = useMemo(() => currentVariants(state).filter((v) => !v.parseError), [state.versions]);
  const seedCode = state.seed.code;
  // tool steps, recomputed only when the collection changes
  const features = useMemo(() => extractFeatures(variants), [variants]); // r4
  const matches = useMemo(() => matchVariants(variants, seedCode), [variants, seedCode]); // r5
  const points = useMemo(() => project(variants.map((v) => v.id), matches), [variants, matches]); // r6

  const [spec, setSpec] = useState<ScatterSpec>({ colorBy: 'simToSeed', sizeBy: 'loc', showLabels: true }); // r7
  const [picked, setPicked] = useState<string[]>([]); // r9
  const [runSet, setRunSet] = useState<string[]>([]); // r11
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [showTable, setShowTable] = useState(false);

  // r8: tool translate (r4 + r6 + r7 -> visual encoding)
  const data: ScatterDatum[] = useMemo(() => {
    const fr = new Map(features.map((f) => [f.id, { ...f, simToSeed: matches.simToSeed[f.id] ?? 0 }]));
    const range = (k: string) => {
      const vals = [...fr.values()].map((f) => Number((f as any)[k]));
      return [Math.min(...vals), Math.max(...vals)];
    };
    const roundIdx = [...new Set(variants.map((v) => v.round))];
    return points.map((p) => {
      const f = fr.get(p.id)! as any;
      const v = variants.find((x) => x.id === p.id)!;
      let color = '#2a6fdb';
      if (spec.colorBy === 'usesRegex') color = f.usesRegex ? CAT[1] : CAT[0];
      else if (spec.colorBy === 'round') color = CAT[roundIdx.indexOf(v.round) % CAT.length];
      else if (spec.colorBy !== 'none') {
        const [lo, hi] = range(spec.colorBy);
        color = seqColor((f[spec.colorBy] - lo) / (hi - lo || 1));
      }
      let size = 7;
      if (spec.sizeBy !== 'none') {
        const [lo, hi] = range(spec.sizeBy);
        size = 4 + 10 * ((f[spec.sizeBy] - lo) / (hi - lo || 1));
      }
      return {
        ...p,
        color,
        size,
        label: p.id,
        title: `${p.id}\nloc ${f.loc} · complexity ${f.complexity} · sim-to-seed ${f.simToSeed.toFixed(2)}\ncalls: ${f.calls.join(', ')}`,
      };
    });
  }, [points, features, matches, spec, variants]);

  const pickedVariants = variants.filter((v) => picked.includes(v.id));

  async function runChecked() {
    setBusy(true);
    setError(undefined);
    try {
      const runs = await execute(
        pickedVariants.filter((v) => runSet.includes(v.id)).map((v) => ({ id: v.id, code: v.code })),
        state.genRequest.examples,
      );
      setState((s) => ({ ...s, runs })); // r12
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (variants.length < 2) return <p className="panel hint">Generate at least two valid variants first (Generate tab).</p>;

  const colorOptions = ['none', ...NUMERIC_FEATURES, 'usesRegex', 'round'];
  return (
    <div className="stack">
      <div className="two-col">
        <section className="panel">
          <h2>
            Variant map <span className="id">r6 → r8</span>
          </h2>
          <div className="row controls">
            <span className="id">r7</span>
            <label>
              colour
              <select value={spec.colorBy} onChange={(e) => setSpec({ ...spec, colorBy: e.target.value as ScatterSpec['colorBy'] })}>
                {colorOptions.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </label>
            <label>
              size
              <select value={spec.sizeBy} onChange={(e) => setSpec({ ...spec, sizeBy: e.target.value as ScatterSpec['sizeBy'] })}>
                {['none', ...NUMERIC_FEATURES].map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </label>
            <label className="inline">
              <input type="checkbox" checked={spec.showLabels} onChange={(e) => setSpec({ ...spec, showLabels: e.target.checked })} /> labels
            </label>
          </div>
          <Scatter
            data={data}
            selected={picked}
            showLabels={spec.showLabels}
            onSelect={(ids, additive) => {
              let next = ids;
              if (additive && ids.length === 1) next = picked.includes(ids[0]) ? picked.filter((p) => p !== ids[0]) : [...picked, ids[0]];
              else if (additive) next = [...new Set([...picked, ...ids])];
              setPicked(next);
              setRunSet(next);
            }}
          />
          <p className="hint">
            Nearby points have similar code (MDS of token-trigram distance). Click a point, shift-click to add, or drag to brush. Picked <span className="id">r9</span>: {picked.length}
          </p>
          <button className="link" onClick={() => setShowTable(!showTable)}>
            {showTable ? 'hide' : 'show'} feature table <span className="id">r4</span>
          </button>
          {showTable && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>id</th>
                    <th>loc</th>
                    <th>stmts</th>
                    <th>complexity</th>
                    <th>tokens</th>
                    <th>loops</th>
                    <th>regex</th>
                    <th>sim→seed</th>
                    <th>calls</th>
                  </tr>
                </thead>
                <tbody>
                  {features.map((f) => (
                    <tr key={f.id} className={picked.includes(f.id) ? 'sel' : ''} onClick={() => { setPicked([f.id]); setRunSet([f.id]); }}>
                      <td>{f.id}</td>
                      <td>{f.loc}</td>
                      <td>{f.statements}</td>
                      <td>{f.complexity}</td>
                      <td>{f.tokens}</td>
                      <td>{f.loops}</td>
                      <td>{f.usesRegex ? '✓' : ''}</td>
                      <td>{(matches.simToSeed[f.id] ?? 0).toFixed(2)}</td>
                      <td className="small">{f.calls.join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="panel">
          <h2>
            Compare picked variants <span className="id">r10</span>
          </h2>
          {!pickedVariants.length && <p className="hint">Pick variants on the map to compare them with the seed.</p>}
          <div className="compare">
            {pickedVariants.map((v) => {
              const diff = diffLines(seedCode, v.code).filter((d) => d.kind !== 'del');
              return (
                <div key={v.id} className="card">
                  <div className="card-h">
                    <label className="inline">
                      <input type="checkbox" checked={runSet.includes(v.id)} onChange={(e) => setRunSet(e.target.checked ? [...runSet, v.id] : runSet.filter((x) => x !== v.id))} /> <b>{v.id}</b>
                    </label>
                    <span className="small">sim→seed {(matches.simToSeed[v.id] ?? 0).toFixed(2)}</span>
                  </div>
                  <Code code={diff.map((d) => d.text).join('\n')} marks={diff.map((d) => (d.kind === 'add' ? 'add' : undefined))} maxHeight={320} />
                </div>
              );
            })}
          </div>
          {pickedVariants.length > 0 && (
            <div className="row">
              <span className="id">r11</span>
              <button className="primary" disabled={busy || !runSet.some((id) => picked.includes(id))} onClick={runChecked}>
                {busy ? 'Running…' : `Run ${runSet.filter((id) => picked.includes(id)).length} checked on example inputs`}
              </button>
            </div>
          )}
          {error && <p className="err">{error}</p>}
          <p className="hint">Green lines are not in the seed.</p>
        </section>
      </div>
      <section className="panel">
        <h2>
          Runs <span className="id">r12</span>
        </h2>
        <RunsTable runs={state.runs} onReseed={(r) => onReseed(r.id)} />
      </section>
    </div>
  );
}
