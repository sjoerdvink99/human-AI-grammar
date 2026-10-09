// P4: r3_2 -> [tool compose] r19 -> [tool extract] r20 -> [tool match] r21 + r22 -> [tool translate] r23
//     -> [human specify] r24 -> [tool translate] r25 -> [human select] r26 -> [tool translate] r27
//     -> [human select] r28 -> [tool execute] r29
import { useMemo, useState } from 'react';
import type { GraphSpec, Variant } from '../../shared/types.ts';
import { composeVariants } from '../../shared/compose.ts';
import { END, START, extractStatements, layoutGraph, matchStatements } from '../../shared/statements.ts';
import { execute } from '../api.ts';
import { Code } from '../components/Code.tsx';
import { RunsTable } from '../components/RunsTable.tsx';
import { type AppState, currentVariants } from '../state.ts';

interface Props {
  state: AppState;
  setState: React.Dispatch<React.SetStateAction<AppState>>;
}

const CW = 190;
const RH = 30;
const NW = 170;

export function RecombineTab({ state, setState }: Props) {
  const variants = useMemo(() => currentVariants(state).filter((v) => !v.parseError), [state.versions]);
  const [maxChildren, setMaxChildren] = useState(30);
  const [composed, setComposed] = useState<Variant[] | null>(null); // r19
  const statements = useMemo(() => (composed ? extractStatements(composed) : []), [composed]); // r20
  const { matches, graph } = useMemo(() => matchStatements(statements), [statements]); // r21 + r22
  const layout = useMemo(() => layoutGraph(graph, matches), [graph, matches]); // r23
  const [spec, setSpec] = useState<GraphSpec>({ minEdgeWeight: 1, minNodeCount: 1, showLabels: true }); // r24
  const [pickedNodes, setPickedNodes] = useState<string[]>([]); // r26
  const [runSet, setRunSet] = useState<string[]>([]); // r28
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // r27: programs that contain every picked statement
  const matching = useMemo(() => {
    if (!composed || !pickedNodes.length) return [];
    const has = new Map<string, Set<string>>();
    for (const r of statements) has.set(r.programId, (has.get(r.programId) ?? new Set()).add(r.key));
    return composed.filter((p) => pickedNodes.every((k) => k === START || k === END || has.get(p.id)?.has(k)));
  }, [composed, pickedNodes, statements]);

  if (variants.length < 2) return <p className="panel hint">Generate at least two valid variants first.</p>;

  const pos = new Map(layout.map((p) => [p.id, p]));
  const visibleNodes = graph.nodes.filter((n) => n.key === START || n.key === END || n.count >= spec.minNodeCount);
  const visible = new Set(visibleNodes.map((n) => n.key));
  const edges = graph.edges.filter((e) => e.weight >= spec.minEdgeWeight && visible.has(e.from) && visible.has(e.to));
  const maxX = Math.max(1, ...layout.map((p) => p.x));
  const maxY = Math.max(1, ...layout.map((p) => p.y));
  const nx = (k: string) => (pos.get(k)!.x) * CW - CW + 10;
  const ny = (k: string) => pos.get(k)!.y * RH + 10;
  const maxW = Math.max(1, ...graph.edges.map((e) => e.weight));
  const nComposed = composed?.length ?? 0;

  async function run() {
    setBusy(true);
    setError(undefined);
    try {
      const runs = await execute(
        matching.filter((p) => runSet.includes(p.id)).map((p) => ({ id: p.id, code: p.code })),
        state.genRequest.examples,
      );
      setState((s) => ({ ...s, composedRuns: runs })); // r29
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <section className="panel">
        <h2>
          Recombine variants <span className="id">r19</span>
        </h2>
        <div className="row controls">
          <label>
            max children
            <input type="number" min={0} max={200} value={maxChildren} onChange={(e) => setMaxChildren(Number(e.target.value))} />
          </label>
          <button
            className="primary"
            onClick={() => {
              setComposed(composeVariants(variants, maxChildren));
              setPickedNodes([]);
              setRunSet([]);
            }}
          >
            {composed ? 'Recompose' : 'Compose'}
          </button>
          {composed && (
            <span className="hint">
              {variants.length} originals + {nComposed - variants.length} crossover children (first half of one body + second half of another) · {statements.length} statements <span className="id">r20</span> · {matches.length} distinct <span className="id">r21</span>
            </span>
          )}
        </div>
      </section>

      {composed && (
        <section className="panel">
          <h2>
            Statement graph <span className="id">r22 → r23 → r25</span>
          </h2>
          <div className="row controls">
            <span className="id">r24</span>
            <label>
              min edge weight
              <input type="number" min={1} max={maxW} value={spec.minEdgeWeight} onChange={(e) => setSpec({ ...spec, minEdgeWeight: Number(e.target.value) })} />
            </label>
            <label>
              min programs per statement
              <input type="number" min={1} value={spec.minNodeCount} onChange={(e) => setSpec({ ...spec, minNodeCount: Number(e.target.value) })} />
            </label>
            <label className="inline">
              <input type="checkbox" checked={spec.showLabels} onChange={(e) => setSpec({ ...spec, showLabels: e.target.checked })} /> statement text
            </label>
            {pickedNodes.length > 0 && (
              <button className="link" onClick={() => setPickedNodes([])}>
                clear selection
              </button>
            )}
          </div>
          <p className="hint">Each box is a distinct statement of the function body (shared ones merged); edges follow the statement order in each program, thicker = more programs. Click statements to find programs containing all of them <span className="id">r26</span>.</p>
          <div className="graph-scroll">
            <svg width={maxX * CW + 20} height={(maxY + 1) * RH + 20} className="chart">
              {edges.map((e, i) => {
                const x1 = nx(e.from) + NW;
                const y1 = ny(e.from) + 11;
                const x2 = nx(e.to);
                const y2 = ny(e.to) + 11;
                const back = x2 <= x1;
                const d = back ? `M${x1},${y1} C${x1 + 40},${y1 - 60} ${x2 - 40},${y2 - 60} ${x2},${y2}` : `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`;
                const hot = pickedNodes.includes(e.from) || pickedNodes.includes(e.to);
                return <path key={i} d={d} className={`edge ${hot ? 'hot' : ''}`} strokeWidth={1 + (4 * e.weight) / maxW}><title>{`${e.weight} programs`}</title></path>;
              })}
              {visibleNodes.map((n) => {
                const sel = pickedNodes.includes(n.key);
                const special = n.key === START || n.key === END;
                return (
                  <g key={n.key} transform={`translate(${nx(n.key)},${ny(n.key)})`} className={`node ${sel ? 'sel' : ''} ${special ? 'special' : ''}`} onClick={() => !special && setPickedNodes(sel ? pickedNodes.filter((k) => k !== n.key) : [...pickedNodes, n.key])}>
                    <rect width={NW} height={22} rx={4} />
                    <text x={6} y={15}>
                      {special ? n.text : spec.showLabels ? truncate(n.key, 24) : ''} {!special && <tspan className="count">×{n.count}</tspan>}
                    </text>
                    <title>{`${n.text}\nin ${n.count} programs`}</title>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>
      )}

      {pickedNodes.length > 0 && (
        <section className="panel">
          <h2>
            Programs containing the picked statements <span className="id">r27</span>
          </h2>
          {!matching.length && <p className="hint">No program contains all picked statements.</p>}
          <div className="cards">
            {matching.map((p) => {
              const marks = markLines(p.code, statements.filter((r) => r.programId === p.id && pickedNodes.includes(r.key)).map((r) => r.text));
              return (
                <div key={p.id} className="card">
                  <div className="card-h">
                    <label className="inline">
                      <input type="checkbox" checked={runSet.includes(p.id)} onChange={(e) => setRunSet(e.target.checked ? [...runSet, p.id] : runSet.filter((x) => x !== p.id))} /> <b>{p.id}</b>
                    </label>
                    <span className="tag">{p.origin}</span>
                  </div>
                  <Code code={p.code} marks={marks} maxHeight={260} />
                </div>
              );
            })}
          </div>
          {matching.length > 0 && (
            <div className="row">
              <span className="id">r28</span>
              <button onClick={() => setRunSet(matching.map((m) => m.id))}>check all</button>
              <button className="primary" disabled={busy || !matching.some((m) => runSet.includes(m.id))} onClick={run}>
                {busy ? 'Running…' : `Run ${matching.filter((m) => runSet.includes(m.id)).length} checked`}
              </button>
            </div>
          )}
          {error && <p className="err">{error}</p>}
        </section>
      )}

      {state.composedRuns.length > 0 && (
        <section className="panel">
          <h2>
            Runs of composed programs <span className="id">r29</span>
          </h2>
          <RunsTable runs={state.composedRuns} />
        </section>
      )}
    </div>
  );
}

const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function markLines(code: string, texts: string[]): (string | undefined)[] {
  const marks: (string | undefined)[] = code.split('\n').map(() => undefined);
  for (const t of texts) {
    const at = code.indexOf(t);
    if (at < 0) continue;
    const first = code.slice(0, at).split('\n').length - 1;
    const n = t.split('\n').length;
    for (let i = first; i < first + n; i++) marks[i] = 'hl';
  }
  return marks;
}
