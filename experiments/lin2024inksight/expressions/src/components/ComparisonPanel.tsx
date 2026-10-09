import { useState } from 'react';
import type { ChartSpec, ComparisonCard, DataSubset } from '../types';
import { requestComparisons } from '../api';
import {
  composeComparisonCards,
  expandComparisons,
  extractComparisonFacts,
  translateComparisons,
} from '../tools/comparisons';
import { useStore } from '../state/store';

/**
 * Process 2: chart_spec_1 + sketch_1 + data_subset_1
 *   → [tool_2 expand] → [tool_2 extract] → [tool_3 translate] → [model modify]~ → [tool_4 compose]
 *   → comparison_cards_1* → [human select] unwanted → [human modify] → comparison_cards_2*
 */
export function ComparisonPanel({ spec, subset, cardId }: { spec: ChartSpec; subset: DataSubset; cardId: string }) {
  const { state, dispatch } = useStore();
  const card = state.cards.find((c) => c.id === cardId);
  const [status, setStatus] = useState<'idle' | 'loading' | 'review'>('idle');
  const [cards, setCards] = useState<ComparisonCard[]>([]);
  const [unwanted, setUnwanted] = useState<Set<string>>(new Set());
  const [warning, setWarning] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  const options = expandComparisons(spec, subset);

  async function suggest() {
    setStatus('loading');
    setError(undefined);
    const opts = expandComparisons(spec, subset); // comparison_options_1*
    const facts = extractComparisonFacts(spec, subset, opts); // comparison_facts_1*
    const drafts = translateComparisons(facts, subset.rows.length); // comparison_drafts_1*
    try {
      const res = await requestComparisons({ chartTitle: spec.title, comparisonDrafts: drafts }); // comparison_texts_1*
      setCards(composeComparisonCards(opts, facts, res.comparisonTexts)); // comparison_cards_1*
      setWarning(res.warning);
      setUnwanted(new Set());
      setStatus('review');
    } catch (e) {
      setError((e as Error).message);
      setStatus('idle');
    }
  }

  function apply() {
    // comparison_cards_2*: kept cards with the user's edits, attached to the documentation card
    const kept = cards.filter((c) => !unwanted.has(c.id));
    dispatch({ type: 'setComparisons', id: cardId, comparisons: [...(card?.comparisons ?? []), ...kept] });
    setCards([]);
    setStatus('idle');
  }

  if (options.length === 0) return null;

  return (
    <div className="comparisons">
      <div className="row">
        <h3>Comparisons</h3>
        {status === 'idle' && (
          <button onClick={suggest} title={options.map((o) => o.label).join('\n')}>
            Suggest comparisons ({options.length})
          </button>
        )}
      </div>
      {error && <p className="warn small">{error}</p>}
      {card && card.comparisons.length > 0 && status === 'idle' && (
        <ul className="kept">
          {card.comparisons.map((c) => (
            <li key={c.id}>
              <span className="chip">{c.label}</span> {c.text}
            </li>
          ))}
        </ul>
      )}
      {status === 'loading' && (
        <div className="loading">
          <span className="spinner" /> Computing and phrasing {options.length} comparisons…
        </div>
      )}
      {status === 'review' && (
        <>
          {warning && <p className="warn small">{warning}</p>}
          <p className="muted small">Mark comparisons you don't want, edit the rest, then add them to the card.</p>
          <ul className="cmp-cards">
            {cards.map((c) => {
              const off = unwanted.has(c.id);
              return (
                <li key={c.id} className={off ? 'discarded' : ''}>
                  <div className="row">
                    <span className="chip">{c.label}</span>
                    <label className="small">
                      <input
                        type="checkbox"
                        checked={off}
                        onChange={() => {
                          const n = new Set(unwanted);
                          if (off) n.delete(c.id);
                          else n.add(c.id);
                          setUnwanted(n);
                        }}
                      />{' '}
                      discard
                    </label>
                  </div>
                  <textarea
                    rows={2}
                    value={c.text}
                    disabled={off}
                    onChange={(e) => setCards(cards.map((x) => (x.id === c.id ? { ...x, text: e.target.value } : x)))}
                  />
                </li>
              );
            })}
          </ul>
          <div className="row">
            <button className="primary" onClick={apply} disabled={cards.length === unwanted.size}>
              Add {cards.length - unwanted.size} to card
            </button>
            <button onClick={() => setStatus('idle')}>Cancel</button>
          </div>
        </>
      )}
    </div>
  );
}
