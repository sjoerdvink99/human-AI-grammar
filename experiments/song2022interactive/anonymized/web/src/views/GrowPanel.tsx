// Process 6: [human specify] r18 → [tool modify] r19 → [model_1 match] r20 → [tool compose] r21 → loop
// (tool modify r19_n → model_1 match r22 → tool compose r21) until a check in code stops it.
// Process 7 then runs automatically: [model_2 match] r23 → [tool assign] r24 → [tool translate] r25.
import { useState } from 'react';
import { ATOM_LABELS, type Alignment, type ComposedResult, type Graph, type GrowLabel, type GrowRound, type QueryGraph } from '../../../shared/types.ts';
import { MAX_GROW_ROUNDS, assignAlignment, composeResults, growQuery, initialComposed } from '../../../shared/tools.ts';
import { api } from '../api.ts';
import { GraphDraw, LABEL_COLORS } from './GraphDraw.tsx';
import { MatchGallery, queryColors } from './MatchGallery.tsx';

export function GrowPanel({ r7, r8 }: { r7: QueryGraph; r8: Graph[] }) {
  const [r18, setR18] = useState<GrowLabel>('O');
  const [rounds, setRounds] = useState<GrowRound[]>([]);
  const [r21, setR21] = useState<ComposedResult | null>(null);
  const [final, setFinal] = useState<{ r19: QueryGraph; r24: Alignment[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [stopReason, setStopReason] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setError(null);
    setRounds([]);
    setFinal(null);
    setStopReason('');
    let composed = initialComposed(r8);
    let query = r7;
    const kept: GrowRound[] = [];
    try {
      for (let round = 1; ; round++) {
        // loop check in code
        if (round > MAX_GROW_ROUNDS) {
          setStopReason(`stopped after ${MAX_GROW_ROUNDS} rounds`);
          break;
        }
        if (!composed.graphs.length) break;
        const next = growQuery(query, r18, round); // [tool modify] → r19_round
        setBusy(`round ${round}: model_1 matching grown pattern against ${composed.graphs.length} graphs…`);
        const { matches } = await api.model1Match(next, composed.graphs.map((g) => g.id)); // [model_1 match] → r20 / r22
        const ids = matches.map((m) => m.graphId);
        kept.push({ round, query: next, matchedIds: ids });
        setRounds([...kept]);
        if (!ids.length) {
          setStopReason(`round ${round} matched nothing — keeping round ${round - 1}`);
          break;
        }
        composed = composeResults(composed, ids, round); // [tool compose] → r21
        query = next;
        setR21(composed);
      }
      setR21(composed);
      if (query === r7) {
        setBusy(null);
        return;
      }
      // Process 7, starting from the final r19 + r21.
      setBusy(`model_2 aligning grown pattern with ${composed.graphs.length} graphs…`);
      const { scores } = await api.model2Match(query, composed.graphs.map((g) => g.id)); // [model_2 match] → r23
      setFinal({ r19: query, r24: assignAlignment(scores) }); // [tool assign] → r24
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="row">
        <span>Grow pattern by attaching:</span>
        <div className="seg">
          {ATOM_LABELS.map((l) => (
            <button
              key={l}
              className={l === r18 ? 'on' : ''}
              style={{ borderColor: LABEL_COLORS[l] }}
              onClick={() => setR18(l)}
              disabled={!!busy}
            >
              {l}
            </button>
          ))}
        </div>
        <button onClick={run} disabled={!!busy || !r8.length}>
          Grow &amp; match
        </button>
      </div>
      <p className="muted">
        Each round attaches one {r18} node to the lowest-degree pattern node and keeps only matches that still contain the grown
        pattern (max {MAX_GROW_ROUNDS} rounds).
      </p>
      {busy && <p className="loading">{busy}</p>}
      {error && <p className="error">{error}</p>}
      {rounds.length > 0 && (
        <div className="rounds">
          <div className="round">
            <GraphDraw graph={r7} width={90} height={90} />
            <div>
              start · {r8.length} graphs
            </div>
          </div>
          {rounds.map((r) => (
            <div key={r.round} className={`round ${r.matchedIds.length ? '' : 'failed'}`}>
              <GraphDraw graph={r.query} width={90} height={90} highlight={new Map([[`g${r.round}`, '#111']])} />
              <div>
                r19_{r.round} · {r.matchedIds.length} graphs
              </div>
            </div>
          ))}
        </div>
      )}
      {stopReason && <p className="muted">{stopReason}</p>}
      {r21 && !busy && (
        <>
          <h4>
            Results {final ? '(aligned with grown pattern)' : ''} — {r21.graphs.length} graphs
          </h4>
          {final && (
            <div className="row">
              <GraphDraw graph={final.r19} width={110} height={110} highlight={queryColors(final.r19)} showIds />
              <span className="muted">final grown pattern r19</span>
            </div>
          )}
          <MatchGallery
            graphs={r21.graphs}
            query={final?.r19}
            alignment={final?.r24}
            badge={(g) => `survived round ${r21.survivedRound[g.id] ?? 0}`}
          />
        </>
      )}
    </div>
  );
}
