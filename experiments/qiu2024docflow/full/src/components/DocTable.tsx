// retrieval_table / keyword_results / document_table: a table of documents from corpus_1.
import { Fragment, useMemo, useState } from 'react';
import type { Corpus } from '../../shared/types';
import { titleField } from '../pipeline';

export interface ExtraColumn { name: string; value: (id: string) => string | number | undefined }

export function DocTable({ corpus, ids, extra = [], highlight, bodyFields, maxHeight = 240 }: {
  corpus: Corpus | null;
  ids: string[];
  extra?: ExtraColumn[];
  highlight?: string;
  bodyFields?: string[];
  maxHeight?: number;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [limit, setLimit] = useState(100);
  const byId = useMemo(() => new Map(corpus?.rows.map((r) => [r.__id, r]) ?? []), [corpus]);
  if (!corpus) return <div className="muted">No corpus loaded.</div>;
  const tf = titleField(corpus);
  const fields = (bodyFields?.length ? bodyFields : corpus.columns).filter((f) => f !== tf);
  const mark = (text: string) => {
    if (!highlight) return text;
    const i = text.toLowerCase().indexOf(highlight.toLowerCase());
    if (i < 0) return text;
    return <>{text.slice(0, i)}<mark>{text.slice(i, i + highlight.length)}</mark>{text.slice(i + highlight.length)}</>;
  };
  return (
    <div className="doctable nowheel nodrag" style={{ maxHeight }}>
      <table>
        <thead>
          <tr><th>id</th><th>{tf}</th>{extra.map((c) => <th key={c.name}>{c.name}</th>)}</tr>
        </thead>
        <tbody>
          {ids.slice(0, limit).map((id) => {
            const r = byId.get(id);
            if (!r) return null;
            return (
              <Fragment key={id}>
                <tr className={open === id ? 'open' : ''} onClick={() => setOpen(open === id ? null : id)}>
                  <td className="mono">{id}</td>
                  <td>{mark(r[tf] ?? '')}</td>
                  {extra.map((c) => {
                    const v = c.value(id);
                    return <td key={c.name} className={typeof v === 'number' ? 'num' : ''}>{typeof v === 'number' ? v.toFixed(3) : v}</td>;
                  })}
                </tr>
                {open === id && (
                  <tr className="detail"><td colSpan={2 + extra.length}>
                    {fields.map((f) => <div key={f}><b>{f}:</b> {mark(r[f] ?? '')}</div>)}
                  </td></tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {ids.length > limit && <button className="link" onClick={() => setLimit(limit + 200)}>show more ({ids.length - limit} hidden)</button>}
      {ids.length === 0 && <div className="muted pad">No documents.</div>}
    </div>
  );
}
