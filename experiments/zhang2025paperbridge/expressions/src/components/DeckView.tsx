// Process 9: human select (chosen_slides_1) → tool_3 compose (slide_deck_1)
import { useMemo, useState } from "react";
import { composeDeck, svgDataUri } from "../compose.ts";
import { latest, type Project } from "../project.ts";

export default function DeckView({ project }: { project: Project }) {
  const order = ["slide_1", "slide_2", "slide_3"];
  const slides = [...project.slides].sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source));
  const [chosen, setChosen] = useState<string[]>(slides.map((s) => s.id)); // chosen_slides_1 (ordered)

  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const move = (id: string, d: -1 | 1) =>
    setChosen((c) => {
      const i = c.indexOf(id);
      const j = i + d;
      if (i < 0 || j < 0 || j >= c.length) return c;
      const n = [...c];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  const deckTitle = latest(project.topdown.history)?.title ?? latest(project.bottomup.history)?.title ?? "Research perspective";
  // tool_3 compose → slide_deck_1
  const deckHtml = useMemo(
    () => composeDeck(deckTitle, chosen.map((id) => slides.find((s) => s.id === id)?.svg).filter((s): s is string => !!s)),
    [chosen, slides, deckTitle],
  );

  function download() {
    const blob = new Blob([deckHtml], { type: "text/html" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${deckTitle.replace(/[^\w]+/g, "-").toLowerCase()}-deck.html`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  function present() {
    const w = window.open("", "_blank");
    if (w) {
      w.document.write(deckHtml);
      w.document.close();
    }
  }

  return (
    <div className="view">
      <header className="view-head">
        <h1>Deck</h1>
        <p className="muted">Choose and order slides, then present or download the deck (HTML; print to PDF from the browser).</p>
      </header>
      <section className="card">
        <div className="deck-grid">
          {slides.map((s) => {
            const pos = chosen.indexOf(s.id);
            return (
              <div key={s.id} className={`deck-item ${pos >= 0 ? "chosen" : ""}`}>
                <img src={svgDataUri(s.svg)} alt={s.label} onClick={() => toggle(s.id)} />
                <div className="row between">
                  <label className="row small">
                    <input type="checkbox" checked={pos >= 0} onChange={() => toggle(s.id)} />
                    {pos >= 0 ? `#${pos + 1} · ` : ""}
                    {s.label}
                  </label>
                  {pos >= 0 && (
                    <span>
                      <button className="icon" onClick={() => move(s.id, -1)} title="Earlier">
                        ↑
                      </button>
                      <button className="icon" onClick={() => move(s.id, 1)} title="Later">
                        ↓
                      </button>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="row">
          <button className="primary" disabled={!chosen.length} onClick={present}>
            ▶ Present
          </button>
          <button disabled={!chosen.length} onClick={download}>
            ⬇ Download deck (.html)
          </button>
          <span className="muted small">{chosen.length} slides in deck</span>
        </div>
      </section>
    </div>
  );
}
