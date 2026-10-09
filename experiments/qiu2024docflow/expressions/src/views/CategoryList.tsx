import * as d3 from 'd3';
import type { Categorization } from '../types';

export const categoryColor = d3.scaleOrdinal<number, string>(d3.schemeTableau10);

/** category_names_1 + memberships shown as labelled chips; selectable when `chosen` is given (chosen_categories_1). */
export function CategoryList({
  cat,
  chosen,
  onToggle,
}: {
  cat: Categorization;
  chosen?: number[];
  onToggle?: (c: number) => void;
}) {
  const counts = cat.names.map((_, c) => cat.memberships.filter((m) => m === c).length);
  return (
    <div className="category-list">
      {cat.names.map((name, c) => {
        const on = chosen?.includes(c);
        return (
          <div
            key={c}
            className={`category ${onToggle ? 'selectable' : ''} ${on ? 'on' : ''}`}
            onClick={() => onToggle?.(c)}
            title={onToggle ? 'Click to choose this category' : undefined}
          >
            {onToggle && <input type="checkbox" readOnly checked={!!on} />}
            <i style={{ background: categoryColor(c) }} />
            <div>
              <div>
                <strong>{name}</strong> <span className="muted">· {counts[c]} docs</span>
              </div>
              <div className="muted small-text">{cat.topAnswers[c].join(' · ')}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function CategoryBadge({ name, index }: { name: string; index: number }) {
  return (
    <span className="badge" style={{ borderColor: categoryColor(index) }}>
      <i style={{ background: categoryColor(index) }} />
      {name}
    </span>
  );
}
