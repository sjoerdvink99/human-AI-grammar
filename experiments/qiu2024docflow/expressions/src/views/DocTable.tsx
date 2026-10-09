import { useState, type ReactNode } from 'react';
import { docId, docText, downloadCsv } from '../tools/csv';
import type { Corpus } from '../types';

export interface ExtraColumn {
  header: string;
  values: (string | number)[];
  render?: (v: string | number, i: number) => ReactNode;
}

/** tool_1 translate: a collection of documents -> a table (retrieval_table, keyword_results, document_table, …). */
export function DocTable({
  corpus,
  rows,
  extra = [],
  title,
  exportName,
  highlight,
  maxRows = 300,
}: {
  corpus: Corpus;
  rows: number[];
  extra?: ExtraColumn[];
  title?: string;
  exportName?: string;
  highlight?: RegExp;
  maxRows?: number;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const exportRows = () =>
    downloadCsv(
      exportName ?? 'documents.csv',
      rows.map((r, i) => ({
        ...corpus.rows[r],
        ...Object.fromEntries(extra.map((e) => [e.header, e.values[i]])),
      })),
    );
  const mark = (text: string) => {
    if (!highlight) return text;
    return text.split(highlight).map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : part));
  };
  return (
    <div className="doc-table">
      <div className="table-head">
        <strong>{title ?? 'Documents'}</strong>
        <span className="muted">{rows.length} documents</span>
        {exportName !== undefined && rows.length > 0 && (
          <button className="small" onClick={exportRows}>
            Export CSV
          </button>
        )}
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>id</th>
              {extra.map((e) => (
                <th key={e.header}>{e.header}</th>
              ))}
              <th>text</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, maxRows).map((r, i) => {
              const text = docText(corpus, r);
              return (
                <tr key={`${r}-${i}`} onClick={() => setOpen(open === i ? null : i)} className={open === i ? 'open' : ''}>
                  <td className="muted">{i + 1}</td>
                  <td className="mono">{docId(corpus, r)}</td>
                  {extra.map((e) => (
                    <td key={e.header} className="extra">
                      {e.render ? e.render(e.values[i], i) : typeof e.values[i] === 'number' ? (e.values[i] as number).toFixed(3) : e.values[i]}
                    </td>
                  ))}
                  <td className="text">{open === i ? mark(text) : mark(text.length > 160 ? text.slice(0, 160) + '…' : text)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length > maxRows && <div className="muted pad">…{rows.length - maxRows} more (export to see all)</div>}
        {rows.length === 0 && <div className="muted pad">No documents.</div>}
      </div>
    </div>
  );
}
