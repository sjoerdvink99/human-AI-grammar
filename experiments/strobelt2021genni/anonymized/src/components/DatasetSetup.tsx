// Creates r1 (artifact tabular) from a CSV upload or the bundled sample.
import Papa from "papaparse";
import { useState } from "react";
import type { Dataset, Row } from "../types";

interface Parsed {
  name: string;
  columns: string[];
  records: Record<string, string>[];
}

export function DatasetSetup({ onReady, onCancel }: { onReady: (ds: Dataset) => void; onCancel?: () => void }) {
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [textColumn, setTextColumn] = useState("");
  const [goldColumn, setGoldColumn] = useState("");
  const [labelsText, setLabelsText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = (name: string, csv: string, defaults?: { labels: string }) => {
    const res = Papa.parse<Record<string, string>>(csv, { header: true, skipEmptyLines: true });
    const columns = res.meta.fields ?? [];
    if (!columns.length || !res.data.length) {
      setError("The CSV has no header row or no data rows.");
      return;
    }
    setError(null);
    setParsed({ name, columns, records: res.data });
    const textGuess =
      columns.find((c) => /text|message|content|body|review|comment/i.test(c)) ??
      columns.reduce((a, b) => ((res.data[0][a] ?? "").length >= (res.data[0][b] ?? "").length ? a : b));
    setTextColumn(textGuess);
    const goldGuess = columns.find((c) => /^(label|gold|category|class)$/i.test(c)) ?? "";
    setGoldColumn(goldGuess);
    if (goldGuess) {
      const uniq = [...new Set(res.data.map((r) => (r[goldGuess] ?? "").trim()).filter(Boolean))];
      setLabelsText(uniq.slice(0, 12).join(", "));
    } else setLabelsText(defaults?.labels ?? "");
  };

  const onFile = (f: File) => f.text().then((t) => load(f.name, t));
  const loadSample = async () => {
    const t = await (await fetch("/sample-feedback.csv")).text();
    load("sample-feedback.csv", t, { labels: "bug, feature_request, question, praise" });
  };

  const labels = [...new Set(labelsText.split(",").map((s) => s.trim()).filter(Boolean))];

  const create = () => {
    if (!parsed) return;
    if (labels.length < 2) return setError("Give at least two labels.");
    const rows: Row[] = parsed.records.map((rec, i) => {
      const g = goldColumn ? (rec[goldColumn] ?? "").trim() : "";
      const gold = labels.find((l) => l.toLowerCase() === g.toLowerCase());
      const fields = { ...rec };
      if (goldColumn) delete fields[goldColumn];
      return { id: `row${i + 1}`, fields, gold };
    });
    onReady({
      name: parsed.name,
      columns: parsed.columns.filter((c) => c !== goldColumn),
      rows,
      textColumn,
      labels,
    });
  };

  return (
    <div className="setup card">
      <h2>Load a dataset</h2>
      <p className="muted">
        A CSV with one item per row. You will label the items with a model, guided by a rubric that you build from examples.
      </p>
      <div className="row gap">
        <label className="btn">
          Upload CSV…
          <input type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        </label>
        <button className="btn" onClick={loadSample}>
          Use sample (customer feedback)
        </button>
        {onCancel && (
          <button className="btn ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
      {parsed && (
        <div className="setup-form">
          <div className="muted">
            {parsed.name}: {parsed.records.length} rows, columns {parsed.columns.join(", ")}
          </div>
          <label>
            Text column
            <select value={textColumn} onChange={(e) => setTextColumn(e.target.value)}>
              {parsed.columns.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Existing labels column (optional, becomes confirmed labels)
            <select value={goldColumn} onChange={(e) => setGoldColumn(e.target.value)}>
              <option value="">— none —</option>
              {parsed.columns
                .filter((c) => c !== textColumn)
                .map((c) => (
                  <option key={c}>{c}</option>
                ))}
            </select>
          </label>
          <label>
            Label set (comma-separated)
            <input value={labelsText} onChange={(e) => setLabelsText(e.target.value)} placeholder="e.g. positive, negative, neutral" />
          </label>
          <button className="btn primary" onClick={create} disabled={!textColumn}>
            Start labeling
          </button>
        </div>
      )}
      {error && <div className="error">⚠ {error}</div>}
    </div>
  );
}
