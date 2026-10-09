// Process 1 input: r1 (instruction language) + r2 (artifact multimodal).
import { useEffect, useState } from "react";

export interface AskValue {
  question: string; // r1
  text: string; // r2 (text part)
  image: File | null; // r2 (image part)
}

const EXAMPLE: AskValue = {
  question: "Did air pollution near the harbour get worse after the new ferry terminal opened in 2024?",
  text:
    "Merrow Courier, 12 March 2025 — Residents of the Harbour district say the air has become noticeably dirtier since the new ferry terminal opened in spring 2024. Diesel ferries now dock every hour, and lorries queue along Quay Street. The council says its monitors show particulate levels within legal limits, but campaigners point to repeated haze on winter mornings.",
  image: null,
};

export function AskPanel({ busy, onSubmit }: { busy: boolean; onSubmit: (v: AskValue) => void }) {
  const [v, setV] = useState<AskValue>({ question: "", text: "", image: null });
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!v.image) return setPreview(null);
    const url = URL.createObjectURL(v.image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [v.image]);

  const canSubmit = v.question.trim() && (v.text.trim() || v.image) && !busy;
  return (
    <form
      className="ask"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit) onSubmit(v);
      }}
    >
      <label>
        <span className="field-label">Your question</span>
        <textarea
          rows={2}
          value={v.question}
          placeholder="What do you want to find out?"
          onChange={(e) => setV({ ...v, question: e.target.value })}
        />
      </label>
      <label>
        <span className="field-label">Material — paste text (article, report, notes)</span>
        <textarea rows={6} value={v.text} placeholder="Paste text here…" onChange={(e) => setV({ ...v, text: e.target.value })} />
      </label>
      <div className="row">
        <label className="file">
          <span className="field-label">…and/or an image (photo, chart, screenshot)</span>
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={(e) => setV({ ...v, image: e.target.files?.[0] ?? null })} />
        </label>
        {preview && <img className="thumb" src={preview} alt="attached material" />}
      </div>
      <div className="row">
        <button type="submit" className="primary" disabled={!canSubmit}>
          {busy ? "Interpreting…" : "Interpret"}
        </button>
        <button type="button" className="link" onClick={() => setV(EXAMPLE)} disabled={busy}>
          Load example
        </button>
      </div>
    </form>
  );
}
