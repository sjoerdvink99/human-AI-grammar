// Process 2: r9_1 → [human specify] r10 → [tool evaluate] r8_2 → [tool rank] r9_2 → [human select] r11_1 → [human modify] r11_2
import { useMemo, useState } from "react";
import type { InsightText, R10RankSpec } from "../shared/types";
import { DEFAULT_RANK_SPEC } from "../shared/types";
import { evaluateInsights, rankInsights } from "../shared/evaluate";
import { ScoreBars } from "./ScoreBars";

export function P2Rank({ r9_1, onChosen }: { r9_1: InsightText[]; onChosen: (r11_2: string) => void }) {
  const [r10, setR10] = useState<R10RankSpec>(DEFAULT_RANK_SPEC);
  const r8_2 = useMemo(() => evaluateInsights(r9_1, r10), [r9_1, r10]); // [tool evaluate]
  const r9_2 = useMemo(() => rankInsights(r9_1, r8_2), [r9_1, r8_2]); // [tool rank]
  const [r11_1, setR11_1] = useState<InsightText | null>(null);
  const [r11_2, setR11_2] = useState("");

  const setW = (k: keyof R10RankSpec["weights"], v: number) => setR10({ ...r10, weights: { ...r10.weights, [k]: v } });

  return (
    <div className="p2">
      <section className="panel">
        <h2>r10 · Ranking criteria <em>instruction record</em></h2>
        {(Object.keys(r10.weights) as (keyof R10RankSpec["weights"])[]).map((k) => (
          <label key={k} className="slider">
            <span>{k}</span>
            <input type="range" min={0} max={3} step={0.5} value={r10.weights[k]} onChange={(e) => setW(k, Number(e.target.value))} />
            <span className="mono">{r10.weights[k].toFixed(1)}</span>
          </label>
        ))}
        <label className="field">
          <span>Must mention (keyword)</span>
          <input value={r10.keyword} placeholder="e.g. weekend" onChange={(e) => setR10({ ...r10, keyword: e.target.value })} />
        </label>
        <button className="ghost" onClick={() => setR10(DEFAULT_RANK_SPEC)}>Reset weights</button>
        <p className="muted small">
          Conciseness rewards 12–30 words. Readability is Flesch reading ease. Specificity counts numbers and comparisons.
          Novelty is 1 minus the highest word overlap with any other insight.
        </p>
      </section>

      <section className="panel">
        <h2>r9_2 · Ranked insights <em>artifact language*</em></h2>
        <ol className="cards">
          {r9_2.map((t) => {
            const sc = r8_2.find((s) => s.id === t.id)!;
            const chosen = r11_1?.id === t.id;
            return (
              <li key={t.id} className={chosen ? "card chosen" : "card"}>
                <p>{t.text}</p>
                <ScoreBars s={sc} showKeyword={!!r10.keyword.trim()} />
                <button className={chosen ? "primary small" : "ghost small"} onClick={() => { setR11_1(t); setR11_2(t.text); }}>
                  {chosen ? "Selected" : "Select"}
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="panel">
        <h2>r11 · Chosen insight <em>artifact language</em></h2>
        {!r11_1 ? <p className="muted">Select an insight from the ranking.</p> : (
          <>
            <textarea rows={6} value={r11_2} onChange={(e) => setR11_2(e.target.value)} />
            <div className="row">
              <button className="ghost" disabled={r11_2 === r11_1.text} onClick={() => setR11_2(r11_1.text)}>Revert to selected (r11_1)</button>
              <button className="primary" disabled={!r11_2.trim()} onClick={() => onChosen(r11_2.trim())}>Make data comic →</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
