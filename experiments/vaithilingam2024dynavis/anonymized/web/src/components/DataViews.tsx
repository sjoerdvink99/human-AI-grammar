import type { DataSummary, Dataset, Validation } from '../../../shared/types';

/** r1 / r30 table preview */
export function DataTable({ data, limit = 50 }: { data: Dataset; limit?: number }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>{data.columns.map((c) => <th key={c}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {data.rows.slice(0, limit).map((r, i) => (
            <tr key={i}>{data.columns.map((c) => <td key={c}>{formatCell(r[c])}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <div className="muted small">{data.rows.length > limit ? `Showing ${limit} of ${data.rows.length} rows` : `${data.rows.length} rows`}</div>
    </div>
  );
}

function formatCell(v: unknown) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString() : v.toFixed(2);
  return String(v);
}

/** r2 data summary (r2_1 profile, r2_2 enriched) */
export function SummaryView({ summary }: { summary: DataSummary }) {
  return (
    <div className="summary">
      {summary.datasetDescription && <p>{summary.datasetDescription}</p>}
      <ul className="fields">
        {summary.fields.map((f) => (
          <li key={f.name}>
            <div>
              <strong>{f.name}</strong> <span className={`type t-${f.type}`}>{f.type}</span>
              {f.semanticType && <span className="semantic">{f.semanticType}</span>}
            </div>
            {f.description && <div className="small">{f.description}</div>}
            <div className="muted small">
              {f.min !== undefined ? `${f.min} – ${f.max}` : `${f.unique} distinct`}
              {f.missing ? ` · ${f.missing} missing` : ''}
            </div>
          </li>
        ))}
      </ul>
      {!summary.enriched && <div className="muted small">Profile only (model enrichment pending)…</div>}
    </div>
  );
}

/** r5 / r19 / r21 evaluation, shown next to the spec it judges */
export function ValidationBadge({ v }: { v: Validation | null }) {
  if (!v) return null;
  return (
    <div className={`validation ${v.valid ? 'ok' : 'bad'}`}>
      {v.valid ? '✓ valid specification' : `✗ ${v.errors.length} problem${v.errors.length === 1 ? '' : 's'}`}
      {!v.valid && <ul>{v.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
      {v.warnings.length > 0 && <ul className="warn">{v.warnings.map((e, i) => <li key={i}>{e}</li>)}</ul>}
    </div>
  );
}
