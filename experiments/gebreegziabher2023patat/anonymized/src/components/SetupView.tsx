import { useState } from 'react';

/** Starting representation r1: upload a CSV or use the bundled sample. */
export function SetupView({ onLoad }: { onLoad: (csv: string, name: string) => void }) {
  const [err, setErr] = useState('');
  const loadSample = async () => {
    const res = await fetch('/sample-support-messages.csv');
    onLoad(await res.text(), 'sample-support-messages.csv');
  };
  return (
    <div className="center-card">
      <h1>System X</h1>
      <p className="muted">
        Label a text dataset with labeling functions. Load a CSV with one text column, define your labels, label a handful of rows,
        and the system will generate labeling functions, train a label model and label the rest.
      </p>
      <div className="row gap">
        <button className="primary" onClick={loadSample}>Use sample: customer-support messages (80 rows)</button>
        <label className="button">
          Upload CSV…
          <input
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              if (f.size > 20_000_000) return setErr('File is larger than 20 MB.');
              onLoad(await f.text(), f.name);
            }}
          />
        </label>
      </div>
      {err && <p className="error">{err}</p>}
    </div>
  );
}
