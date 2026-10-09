// Process 3, [human evaluate]: (r5 + r7 + r8* + r9) -> r10
import { useState } from "react";
import type { ReviewNote } from "../state.ts";

export default function ReviewPanel({ notes, version, onAdd, onDelete }: { notes: ReviewNote[]; version: number; onAdd: (t: string) => void; onDelete: (i: number) => void }) {
  const [text, setText] = useState("");
  return (
    <div className="side-block">
      <h3>Observations <code>r10</code></h3>
      <textarea rows={3} value={text} placeholder="What do the charts show? What looks wrong?" onChange={(e) => setText(e.target.value)} />
      <button disabled={!text.trim()} onClick={() => { onAdd(text.trim()); setText(""); }}>Save note on v{version}</button>
      <ul className="notes">
        {notes.map((n, i) => (
          <li key={i}>
            <span className="ver">v{n.version}</span> {n.text}
            <button className="icon" onClick={() => onDelete(i)}>×</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
