import { useState } from 'react';
import type { Schema } from '../core/types';

export function parseLabelList(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[\n,]/)) {
    const l = raw.trim();
    if (l && !out.includes(l)) out.push(l);
  }
  return out;
}

/** Process 1, human generate: r1 → r2 (the label schema). */
export function SchemaForm({
  columns, sample, datasetName, onCreate, onCancel,
}: {
  columns: string[];
  sample: Array<Record<string, string>>;
  datasetName: string;
  onCreate: (s: Schema) => void;
  onCancel: () => void;
}) {
  const guess = columns.find((c) => /text|message|body|content|review|comment/i.test(c)) ?? columns[0] ?? '';
  const [textColumn, setTextColumn] = useState(guess);
  const isSample = datasetName.startsWith('sample-');
  const [name, setName] = useState(isSample ? 'Support ticket topic' : '');
  const [description, setDescription] = useState(isSample ? 'What is the customer writing about?' : '');
  const [labels, setLabels] = useState(isSample ? 'billing\nshipping\ntechnical\naccount\npraise' : '');
  const list = parseLabelList(labels);
  const ok = textColumn && name.trim() && list.length >= 2;
  return (
    <div className="center-card wide">
      <h2>Define the label schema</h2>
      <p className="muted">{datasetName} · {columns.length} columns</p>
      <div className="grid2">
        <div>
          <label className="field">Text column
            <select value={textColumn} onChange={(e) => setTextColumn(e.target.value)}>
              {columns.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label className="field">Task name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="field">Description<textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
          <label className="field">Labels (one per line, at least two)<textarea rows={6} value={labels} onChange={(e) => setLabels(e.target.value)} /></label>
          <div className="row gap">
            <button className="primary" disabled={!ok} onClick={() => onCreate({ name: name.trim(), description: description.trim(), textColumn, labels: list })}>Create schema</button>
            <button className="ghost" onClick={onCancel}>Back</button>
          </div>
        </div>
        <div>
          <h4>Preview of “{textColumn}”</h4>
          <ul className="preview">{sample.map((r, i) => <li key={i}>{r[textColumn]}</li>)}</ul>
        </div>
      </div>
    </div>
  );
}
