import { useState } from 'react';
import { parseCsv, SAMPLE_DOCS } from '../data/sample';
import type { Doc, Phrase } from '../lib/types';

interface Props {
  docs: Doc[]; // r1 + r2
  phrases: Phrase[] | null; // r3
  onLoad: (docs: Doc[]) => void;
  onMine: () => void; // [tool_1 extract]
}

export function CorpusPanel({ docs, phrases, onLoad, onMine }: Props) {
  const [err, setErr] = useState<string | null>(null);
  const attrs = Object.keys(docs[0]?.attrs ?? {});
  const maxScore = phrases?.[0]?.score ?? 1;

  async function upload(file: File) {
    try {
      const parsed = parseCsv(await file.text());
      if (parsed.length < 6) throw new Error('Need at least 6 documents');
      setErr(null);
      onLoad(parsed);
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  return (
    <div className="panel corpus">
      <div className="panel-head">
        <h2>Corpus <small>{docs.length} documents · numeric attributes: {attrs.join(', ') || 'none'}</small></h2>
        <div className="row">
          <button className="ghost" onClick={() => onLoad(SAMPLE_DOCS)}>Use sample</button>
          <label className="button ghost">
            Upload CSV
            <input type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          </label>
        </div>
      </div>
      {err && <p className="error">{err}</p>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>id</th>
              <th>text</th>
              {attrs.map((a) => <th key={a} className="num">{a}</th>)}
            </tr>
          </thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.id}>
                <td className="muted">{d.id}</td>
                <td>{d.text}</td>
                {attrs.map((a) => <td key={a} className="num">{d.attrs[a]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button onClick={onMine}>{phrases ? 'Re-mine key phrases' : 'Mine key phrases →'}</button>
      </div>
      {phrases && (
        <div className="phrases">
          <h3>Candidate key phrases <small>TF-IDF, top {phrases.length}</small></h3>
          <div className="chips">
            {phrases.map((p) => (
              <span key={p.phrase} className="chip" title={`${p.docFreq} documents · score ${p.score}`}
                style={{ opacity: 0.45 + 0.55 * (p.score / maxScore) }}>
                {p.phrase} <small>{p.docFreq}</small>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
