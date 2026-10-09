// Data exploration: grouping (processes 8, 9, 10), ranking (process 11), filters (processes 5, 6).
import { useState } from 'react';
import { api } from './api';
import type { AppState, Group, GroupMode, ItemFilter, RankingStrategy } from './types';
import type { Run } from './App';

export function ExploreBar(props: {
  state: AppState; run: Run; busy: boolean; activeCodeId: string | null;
  groupMode: GroupMode; setGroupMode: (m: GroupMode) => void; setGroups: (g: Group[] | null) => void;
  ranking: { codeId: string; strategy: RankingStrategy } | null;
  setRanking: (r: { codeId: string; strategy: RankingStrategy; ranked: string[]; probs: Record<string, number> } | null) => void;
  filter: ItemFilter | null; setFilter: (f: ItemFilter | null) => void;
  search: string; setSearch: (s: string) => void;
  show: 'all' | 'unannotated' | 'recommended'; setShow: (s: 'all' | 'unannotated' | 'recommended') => void;
}) {
  const { state, run, busy, activeCodeId } = props;
  const [k, setK] = useState<number>(Math.max(2, Math.round(Math.sqrt(state.reviews.length / 2))));
  const activeCode = state.codebook.codes.find((c) => c.id === activeCodeId);

  // [human specify] semantic_group_mode / prediction_group_mode / pattern_group_mode
  const chooseGroup = async (mode: GroupMode, kOverride?: number) => {
    props.setGroupMode(mode);
    if (mode === 'none') { props.setGroups(null); return; }
    props.setGroups(null);
    const label = mode === 'semantic' ? 'Embedding and clustering items (first run downloads the embedding model)'
      : mode === 'prediction' ? 'Asking the language model to predict codes'
      : 'Grouping items by the patterns they match';
    const out = await run(label, () => api<{ groups: Group[] }>('/group', { mode, k: kOverride ?? k }));
    if (out) props.setGroups(out.groups);
    else props.setGroupMode('none');
  };

  // [human specify] ranking_strategy → [tool_3 rank]
  const chooseRank = async (strategy: RankingStrategy | 'none') => {
    if (strategy === 'none' || !activeCodeId) { props.setRanking(null); return; }
    const out = await run('Ranking', () => api<{ ranked: string[]; probs: Record<string, number> }>('/rank', { codeId: activeCodeId, strategy }));
    if (out) props.setRanking({ codeId: activeCodeId, strategy, ranked: out.ranked, probs: out.probs });
  };

  const rankedCode = state.codebook.codes.find((c) => c.id === props.ranking?.codeId);

  return (
    <div className="explore">
      <div className="explore-row">
        <input className="search" placeholder="Search text…" value={props.search} onChange={(e) => props.setSearch(e.target.value)} />
        <label>Show
          <select value={props.show} onChange={(e) => props.setShow(e.target.value as typeof props.show)}>
            <option value="all">all items</option>
            <option value="unannotated">not yet coded</option>
            <option value="recommended">with recommendations</option>
          </select>
        </label>
        <span className="sep" />
        <span>Group by</span>
        <div className="segmented">
          {([['none', 'None'], ['semantic', 'Meaning'], ['prediction', 'Predicted code'], ['pattern', 'Patterns']] as [GroupMode, string][]).map(([m, l]) => (
            <button key={m} disabled={busy} className={props.groupMode === m ? 'on' : ''} onClick={() => chooseGroup(m)}
              title={m === 'semantic' ? 'Sentence embeddings + agglomerative clustering' : m === 'prediction' ? 'A pre-trained language model predicts a code for each item from your annotations' : m === 'pattern' ? 'Items that satisfy the same learned patterns' : ''}>
              {l}
            </button>
          ))}
        </div>
        {props.groupMode === 'semantic' && (
          <label title="Number of clusters">k
            <input type="number" min={2} max={30} value={k} onChange={(e) => setK(+e.target.value)} onBlur={() => chooseGroup('semantic', k)} style={{ width: 48 }} />
          </label>
        )}
      </div>
      <div className="explore-row">
        <span>Rank by confidence for</span>
        <b>{activeCode ? activeCode.name : '—'}</b>
        <select disabled={busy || !activeCode} value={props.ranking && props.ranking.codeId === activeCodeId ? props.ranking.strategy : 'none'} onChange={(e) => chooseRank(e.target.value as RankingStrategy | 'none')}>
          <option value="none">dataset order</option>
          <option value="positive">most confident positive</option>
          <option value="negative">most confident negative</option>
          <option value="uncertain">least confident</option>
        </select>
        {props.ranking && rankedCode && rankedCode.id !== activeCodeId && (
          <span className="chip">ranked for {rankedCode.name} <button className="x" onClick={() => props.setRanking(null)}>×</button></span>
        )}
        {props.filter && (
          <span className="chip filter">
            {props.filter.kind === 'pattern' ? 'Items matching' : 'Revised matches of'} <code>{props.filter.key}</code> ({props.filter.items.length})
            <button className="x" onClick={() => props.setFilter(null)}>×</button>
          </span>
        )}
      </div>
    </div>
  );
}
