import type { Aggregation, LabelingFunction, SortKey } from '../core/types';

const SORTS: Array<[SortKey, string]> = [
  ['original', 'Original order'],
  ['uncertain-first', 'Most uncertain first'],
  ['unlabeled-first', 'Unlabelled, uncertain first'],
  ['confident-first', 'Most confident first'],
  ['disagreement', 'Model disagrees with you first'],
  ['label', 'By predicted label'],
];

const AGGS: Array<[Aggregation | 'off', string]> = [
  ['off', 'off'],
  ['majority', 'majority vote'],
  ['unanimous', 'unanimous only'],
  ['first-match', 'first matching LF'],
];

export function Toolbar(p: {
  sortKey: SortKey; // r30 (process 11)
  onSort: (k: SortKey) => void;
  aggregation: Aggregation | 'off'; // r27 (process 10)
  onAggregation: (a: Aggregation | 'off') => void;
  focused: LabelingFunction | null; // r15 (process 6)
  coveredCount: number;
  onClearFocus: () => void;
}) {
  return (
    <div className="toolbar">
      <label>Sort
        <select value={p.sortKey} onChange={(e) => p.onSort(e.target.value as SortKey)}>
          {SORTS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
      </label>
      <label title="Combine raw votes of all candidate LFs without the label model">LF vote column
        <select value={p.aggregation} onChange={(e) => p.onAggregation(e.target.value as Aggregation | 'off')}>
          {AGGS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
      </label>
      {p.focused && (
        <span className="filter-chip">
          Rows covered by <code>{p.focused.code}</code> ({p.coveredCount})
          <button className="link" onClick={p.onClearFocus}>✕</button>
        </span>
      )}
    </div>
  );
}
