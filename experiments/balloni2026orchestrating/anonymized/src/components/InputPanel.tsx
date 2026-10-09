import { useState } from "react";
import type { Session } from "../types";

/** Process 1 inputs: (r1: reference image) + (r2: prompt). */
export function InputPanel({ disabled, onStart, session }: { disabled: boolean; onStart: (ref: string, prompt: string, n: number) => void; session: Session | null }) {
  const [ref, setRef] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [count, setCount] = useState(4);

  const onFile = (f: File | undefined) => {
    if (!f) return;
    const r = new FileReader();
    r.onload = () => setRef(String(r.result));
    r.readAsDataURL(f);
  };

  return (
    <section className="panel">
      <h2>1 · Reference & prompt</h2>
      <label
        className="drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          onFile(e.dataTransfer.files[0]);
        }}
      >
        {ref ? <img src={ref} alt="reference" /> : <span>Drop or choose a reference image</span>}
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => onFile(e.target.files?.[0])} hidden />
      </label>
      <textarea
        placeholder="Describe the image you want, e.g. 'two red foxes sitting under a full moon, flat poster style'"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={4}
      />
      <div className="row">
        <label>
          Images&nbsp;
          <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
            {[2, 3, 4, 5, 6].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <button className="primary" disabled={disabled || !ref || !prompt.trim()} onClick={() => onStart(ref!, prompt, count)}>
          {session ? "Generate new set" : "Generate"}
        </button>
      </div>
    </section>
  );
}
