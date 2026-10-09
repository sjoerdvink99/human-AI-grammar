import { useState } from 'react';
import { useStore } from '../state/store';
import type { DocCard } from '../types';

export const SKETCH_COLORS = ['#e5484d', '#2f6fdf', '#1f9d74', '#e0702b', '#8e4ec6', '#111111'];

/**
 * documentation_cards_n* for the current chart.
 * Process 4 — [human select]: checkboxes → selected_cards_1*, then [human compose] "Group".
 * Process 6 — [human select]: click a card → selected_card_1 (its sketch is highlighted);
 *             [human modify]: edit title/text, recolour or delete the sketch → cards_2 + sketches_2.
 */
export function CardList() {
  const { state, dispatch } = useStore();
  const cards = state.cards.filter((c) => c.chartId === state.chartId);
  const [groupTitle, setGroupTitle] = useState('');

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Documentation cards</h2>
        <span className="muted small">{cards.length} on this chart</span>
      </div>
      {cards.length === 0 && <p className="muted">Cards appear here after you sketch on the chart.</p>}

      {state.selectedCardIds.length > 0 && (
        <form
          className="group-bar"
          onSubmit={(e) => {
            e.preventDefault();
            dispatch({ type: 'groupSelected', title: groupTitle.trim() || `Group ${state.hierarchy.children.length + 1}` });
            setGroupTitle('');
          }}
        >
          <input
            value={groupTitle}
            onChange={(e) => setGroupTitle(e.target.value)}
            placeholder="Group title (e.g. Seasonal pattern)"
            aria-label="Group title"
          />
          <button className="primary" type="submit">
            Group {state.selectedCardIds.length} card{state.selectedCardIds.length === 1 ? '' : 's'}
          </button>
          <button type="button" onClick={() => dispatch({ type: 'clearSelectedCards' })}>
            Clear
          </button>
        </form>
      )}

      <ul className="cards">
        {cards.map((c) => (
          <CardItem key={c.id} card={c} />
        ))}
      </ul>
    </section>
  );
}

function CardItem({ card }: { card: DocCard }) {
  const { state, dispatch } = useStore();
  const sketch = state.sketches.find((s) => s.id === card.sketchId);
  const selected = state.selectedCardId === card.id;
  const checked = state.selectedCardIds.includes(card.id);

  return (
    <li
      className={`card ${selected ? 'selected' : ''}`}
      draggable
      onDragStart={(e) => e.dataTransfer.setData('text/node', `c:${card.id}`)}
    >
      <div className="card-head">
        <input
          type="checkbox"
          checked={checked}
          onChange={() => dispatch({ type: 'toggleSelectCard', id: card.id })}
          aria-label="Select card for grouping"
        />
        <span className="swatch" style={{ background: sketch?.color ?? '#999' }} />
        <button className="link title" onClick={() => dispatch({ type: 'selectCard', id: selected ? null : card.id })}>
          {card.title}
        </button>
        <span className="badge">{card.sketchType}</span>
      </div>
      {!selected && <p className="card-text">{card.text}</p>}
      {!selected && card.comparisons.length > 0 && (
        <p className="muted small">+ {card.comparisons.length} comparison{card.comparisons.length === 1 ? '' : 's'}</p>
      )}
      {selected && (
        <div className="card-edit">
          <label className="small">Title</label>
          <input value={card.title} onChange={(e) => dispatch({ type: 'updateCard', id: card.id, patch: { title: e.target.value } })} />
          <label className="small">Text</label>
          <textarea rows={5} value={card.text} onChange={(e) => dispatch({ type: 'updateCard', id: card.id, patch: { text: e.target.value } })} />
          {card.comparisons.length > 0 && (
            <>
              <label className="small">Comparisons</label>
              <ul className="kept">
                {card.comparisons.map((cmp) => (
                  <li key={cmp.id}>
                    <textarea
                      rows={2}
                      value={cmp.text}
                      onChange={(e) =>
                        dispatch({
                          type: 'setComparisons',
                          id: card.id,
                          comparisons: card.comparisons.map((x) => (x.id === cmp.id ? { ...x, text: e.target.value } : x)),
                        })
                      }
                    />
                    <button
                      className="ghost small"
                      onClick={() =>
                        dispatch({ type: 'setComparisons', id: card.id, comparisons: card.comparisons.filter((x) => x.id !== cmp.id) })
                      }
                    >
                      remove
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {sketch && (
            <div className="row">
              <span className="small">Sketch colour</span>
              {SKETCH_COLORS.map((col) => (
                <button
                  key={col}
                  className={`swatch-btn ${sketch.color === col ? 'on' : ''}`}
                  style={{ background: col }}
                  aria-label={`Colour ${col}`}
                  onClick={() => dispatch({ type: 'updateSketch', id: sketch.id, patch: { color: col } })}
                />
              ))}
            </div>
          )}
          <div className="row">
            <button onClick={() => dispatch({ type: 'selectCard', id: null })}>Done</button>
            <button
              className="danger"
              onClick={() => {
                if (confirm('Delete this card and its sketch?')) dispatch({ type: 'deleteCard', id: card.id });
              }}
            >
              Delete card & sketch
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
