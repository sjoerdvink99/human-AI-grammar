// Process 9 — Export Presentation: human select (chosen_slides) → tool_3 compose (slide_deck .pptx).
import { useState } from "react";
import { exportDeck, generateIllustration } from "../api.ts";
import { useApp } from "../state.tsx";
import { SlidePreview } from "../components/SlidePreview.tsx";
import { Busy, ErrorBox } from "../components/Status.tsx";

const KIND_LABEL = { topdown: "Top-down narrative", bottomup: "Bottom-up narrative", rationale: "Rationale" };

export function SlidesView() {
  const { state, dispatch } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const chosen = new Set(state.chosenSlideIds);
  const setChosen = (ids: string[]) => dispatch({ type: "set", patch: { chosenSlideIds: state.slides.map((s) => s.id).filter((id) => ids.includes(id)) } });

  async function doExport() {
    setError(null);
    setBusy("Building PowerPoint…");
    try {
      const blob = await exportDeck(state.slides.filter((s) => chosen.has(s.id)));
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "research-narrative.pptx";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function redrawIllustration(id: string) {
    const s = state.slides.find((x) => x.id === id);
    const v = s?.kind === "topdown" ? state.topdownPerspective : state.bottomupPerspective;
    if (!s || !v) return;
    setBusy("Generating a new illustration…");
    setError(null);
    try {
      dispatch({ type: "updateSlide", slide: { ...s, illustrationSvg: await generateIllustration(v.current) } });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="view">
      <h2>4 · Slides and export</h2>
      {state.slides.length === 0 ? (
        <p className="muted">No slide drafts yet. Confirm a perspective (“make slide”) or a rationale to create one.</p>
      ) : (
        <>
          <div className="row">
            <span className="muted">Edit text directly on the slides. Tick the drafts to keep, then export.</span>
            <div className="spacer" />
            <span className="muted">{chosen.size} of {state.slides.length} chosen</span>
            {busy ? <Busy message={busy} /> : (
              <button className="primary" disabled={chosen.size === 0} onClick={doExport}>⬇ Export .pptx</button>
            )}
          </div>
          {error && <ErrorBox error={error} />}
          <div className="slide-list">
            {state.slides.map((s, i) => (
              <div key={s.id} className={`card slide-card ${chosen.has(s.id) ? "chosen" : ""}`}>
                <div className="row">
                  <label className="row">
                    <input type="checkbox" checked={chosen.has(s.id)}
                      onChange={(e) => setChosen(e.target.checked ? [...state.chosenSlideIds, s.id] : state.chosenSlideIds.filter((x) => x !== s.id))} />
                    <strong>Slide {i + 1}</strong> <span className="muted">· {KIND_LABEL[s.kind]}{s.framework ? ` · ${s.framework}` : ""}</span>
                  </label>
                  <div className="spacer" />
                  {s.kind !== "rationale" && <button disabled={!!busy} onClick={() => redrawIllustration(s.id)}>↻ Illustration</button>}
                  <button onClick={() => confirm("Delete this slide draft?") && dispatch({ type: "removeSlide", id: s.id })}>Delete</button>
                </div>
                <SlidePreview slide={s} onChange={(slide) => dispatch({ type: "updateSlide", slide })} />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
