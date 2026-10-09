import Papa from "papaparse";
import type { DictionaryEntry } from "../../../shared/types.ts";

const TYPES: DictionaryEntry["type"][] = ["text", "number", "category", "date", "id"];

export function download(name: string, text: string, mime = "text/csv") {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function DataDictionary({ entries, onChange }: { entries: DictionaryEntry[]; onChange: (e: DictionaryEntry[]) => void }) {
  const set = (i: number, patch: Partial<DictionaryEntry>) => onChange(entries.map((e, j) => (j === i ? { ...e, ...patch } : e)));
  return (
    <>
      <table className="dict">
        <thead>
          <tr><th>column</th><th>type</th><th>description</th></tr>
        </thead>
        <tbody>
          {entries.map((e, i) => (
            <tr key={e.column}>
              <td><code>{e.column}</code></td>
              <td>
                <select value={e.type} onChange={(ev) => set(i, { type: ev.target.value as DictionaryEntry["type"] })}>
                  {TYPES.map((t) => <option key={t}>{t}</option>)}
                </select>
              </td>
              <td><input value={e.description} placeholder="What does this column contain?" onChange={(ev) => set(i, { description: ev.target.value })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="ghost" onClick={() => download("data_dictionary.csv", Papa.unparse(entries))}>Export dictionary CSV</button>
    </>
  );
}
