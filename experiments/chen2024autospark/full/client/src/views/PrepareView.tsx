// Process 1 — Prepare Kansei semantic network (offline, before design sessions).
import { useEffect, useState } from "react";
import type { FeedbackRecord, KanseiCandidate } from "../../../shared/types";
import type { Ctx } from "../App";
import { api, imgUrl } from "../api";

export default function PrepareView({ ctx, onDone }: { ctx: Ctx; onDone: () => void }) {
  const { state, run, busy } = ctx;
  const prep = state.prep;
  const [feedback, setFeedback] = useState<FeedbackRecord[]>([]);
  const [minCount, setMinCount] = useState(prep.minCount);
  const [openWord, setOpenWord] = useState<string | null>(null);
  useEffect(() => {
    api<FeedbackRecord[]>("/api/feedback").then(setFeedback);
  }, []);

  const cars = state.images.filter((i) => i.kind === "dataset");
  const stageIdx = ["empty", "extracted", "filtered", "consolidated", "built"].indexOf(prep.stage);

  const runAll = async () => {
    await run("model_1 extracting Kansei words from reviews…", () => api("/api/prep/extract", {}));
    await run("tool_1 filtering words…", () => api("/api/prep/filter", { minCount }));
    await run("model_1 consolidating synonyms…", () => api("/api/prep/consolidate", {}));
  };

  const toggle = (w: string, keep: boolean) => run("Saving review", () => api("/api/prep/review", { keep: { [w]: keep } }));

  return (
    <div className="prepare">
      <section className="card">
        <h2>Source data</h2>
        <p className="muted">
          automotive_feedback: {feedback.length} consumer comments and critic reviews · car_images: {cars.length} car models
        </p>
        <div className="car-strip">
          {cars.map((c) => (
            <figure key={c.id} title={feedback.filter((f) => f.carId === c.carId).map((f) => `(${f.source}) ${f.text}`).join("\n\n")}>
              <img src={imgUrl(c.id)} alt={c.name} />
              <figcaption>{c.name}</figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section className="card steps">
        <h2>Build the Kansei semantic network</h2>
        <ol className="pipeline">
          <li className={stageIdx >= 1 ? "done" : ""}>
            <b>model_1 extract</b> emotion words from every review
            <button disabled={!!busy} onClick={() => run("model_1 extracting Kansei words from reviews…", () => api("/api/prep/extract", {}))}>
              Run
            </button>
            {stageIdx >= 1 && <span className="muted"> {prep.extracted.length} words</span>}
          </li>
          <li className={stageIdx >= 2 ? "done" : ""}>
            <b>tool_1 select</b>: keep words mentioned in ≥{" "}
            <input type="number" min={1} max={10} value={minCount} onChange={(e) => setMinCount(+e.target.value)} className="num" /> reviews, drop
            generic words
            <button disabled={!!busy || stageIdx < 1} onClick={() => run("tool_1 filtering…", () => api("/api/prep/filter", { minCount }))}>
              Run
            </button>
            {stageIdx >= 2 && <span className="muted"> {prep.filtered.length} words</span>}
          </li>
          <li className={stageIdx >= 3 ? "done" : ""}>
            <b>model_1 modify</b>: merge synonyms and normalise
            <button disabled={!!busy || stageIdx < 2} onClick={() => run("model_1 consolidating synonyms…", () => api("/api/prep/consolidate", {}))}>
              Run
            </button>
            {stageIdx >= 3 && <span className="muted"> {prep.consolidated.length} words</span>}
          </li>
          <li className={stageIdx >= 3 ? "done" : ""}>
            <b>Manual review</b>: untick words that should not enter the network (below)
          </li>
          <li className={stageIdx >= 4 ? "done" : ""}>
            <b>tool_1 compose</b>: build the word–word and word–car network
            <button className="primary" disabled={!!busy || stageIdx < 3} onClick={() => run("tool_1 building network (model_2 embeddings)…", () => api("/api/prep/build", {}))}>
              Build network
            </button>
          </li>
        </ol>
        <button className="ghost" disabled={!!busy} onClick={runAll}>
          Run automatic steps 1–3
        </button>
        {prep.log.length > 0 && (
          <details className="log">
            <summary>Log</summary>
            {prep.log.map((l, i) => (
              <div key={i}>{l}</div>
            ))}
          </details>
        )}
      </section>

      {stageIdx >= 1 && (
        <section className="card">
          <h2>{stageIdx >= 3 ? "Review Kansei words (kansei_words_4)" : stageIdx >= 2 ? "Filtered words" : "Extracted words"}</h2>
          <WordTable
            words={stageIdx >= 3 ? prep.consolidated : stageIdx >= 2 ? prep.filtered : prep.extracted}
            reviewable={stageIdx >= 3}
            onToggle={toggle}
            cars={Object.fromEntries(cars.map((c) => [c.carId!, c.name]))}
          />
        </section>
      )}

      {state.network && (
        <section className="card">
          <h2>Semantic network</h2>
          <p className="muted">
            {state.network.words.length} words · {state.network.wordCar.length} word–car links · {state.network.wordWord.length} word–word links · built{" "}
            {new Date(state.network.builtAt).toLocaleString()}
          </p>
          <div className="net-words">
            {state.network.words.map((w) => (
              <button key={w.word} className={openWord === w.word ? "chip active" : "chip"} onClick={() => setOpenWord(openWord === w.word ? null : w.word)}>
                {w.word} <small>{w.count}</small>
              </button>
            ))}
          </div>
          {openWord && (
            <div className="net-detail">
              <div>
                <b>Related words:</b>{" "}
                {state.network.wordWord
                  .filter((e) => e.a === openWord || e.b === openWord)
                  .sort((a, b) => b.weight - a.weight)
                  .map((e) => `${e.a === openWord ? e.b : e.a} (${e.weight.toFixed(2)})`)
                  .join(", ") || "—"}
              </div>
              <div className="car-strip small">
                {state.network.wordCar
                  .filter((e) => e.word === openWord)
                  .sort((a, b) => b.weight - a.weight)
                  .map((e) => {
                    const car = state.network!.cars.find((c) => c.id === e.carId)!;
                    return (
                      <figure key={e.carId}>
                        <img src={imgUrl(car.imageId)} alt={car.name} />
                        <figcaption>
                          {car.name} · {e.weight.toFixed(2)}
                        </figcaption>
                      </figure>
                    );
                  })}
              </div>
            </div>
          )}
          <button className="primary" onClick={onDone}>
            Start ideating →
          </button>
        </section>
      )}
    </div>
  );
}

function WordTable({
  words,
  reviewable,
  onToggle,
  cars,
}: {
  words: KanseiCandidate[];
  reviewable: boolean;
  onToggle: (w: string, keep: boolean) => void;
  cars: Record<string, string>;
}) {
  return (
    <table className="words">
      <thead>
        <tr>
          {reviewable && <th>Keep</th>}
          <th>Word</th>
          <th>Reviews</th>
          {reviewable && <th>Merged from</th>}
          <th>Cars</th>
        </tr>
      </thead>
      <tbody>
        {words.map((w) => (
          <tr key={w.word} className={reviewable && !w.keep ? "dropped" : ""}>
            {reviewable && (
              <td>
                <input type="checkbox" checked={w.keep} onChange={(e) => onToggle(w.word, e.target.checked)} />
              </td>
            )}
            <td>{w.word}</td>
            <td>{w.count}</td>
            {reviewable && <td className="muted">{(w.mergedFrom ?? []).filter((m) => m !== w.word).join(", ")}</td>}
            <td className="muted">{w.carIds.map((c) => cars[c] ?? c).join(", ")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
