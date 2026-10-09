// Process 3: r11_2 → [model_1 generate]~ r12 + r13_1 → [human modify] r13_2 → [human select] r14*
//            → [tool compose] r15* → [model_2 generate]~ r16* → [human compose] r17
import { useMemo, useRef, useState } from "react";
import type { Composition, Illustration, IllustrationPrompt, Selection, Storyboard } from "../shared/types";
import { post, svgUri } from "./api";
import { buildCompositionSvg } from "./compose";

interface StorySpan { id: string; text: string; caption: string }

const firstWords = (t: string, n = 12) => { const w = t.trim().split(/\s+/); return w.slice(0, n).join(" ") + (w.length > n ? "…" : ""); };

export function P3Comic({ r11_2 }: { r11_2: string }) {
  const [r12, setR12] = useState<string | null>(null);
  const [r13_1, setR13_1] = useState<Storyboard | null>(null);
  const [r13_2, setR13_2] = useState<Storyboard | null>(null);
  const [pickedPanels, setPickedPanels] = useState<string[]>([]);
  const [spans, setSpans] = useState<StorySpan[]>([]);
  const [r15, setR15] = useState<IllustrationPrompt[] | null>(null);
  const [r16, setR16] = useState<Illustration[]>([]);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [r17, setR17] = useState<Composition | null>(null);
  const [busy, setBusy] = useState<"" | "story" | "illustrate">("");
  const [error, setError] = useState<string | null>(null);
  const storyRef = useRef<HTMLDivElement>(null);

  async function generateStory() {
    setBusy("story"); setError(null);
    try {
      const out = await post<{ r12: string; r13: Storyboard }>("/api/p3/story", { r11: r11_2 });
      setR12(out.r12); setR13_1(out.r13); setR13_2(out.r13);
      setPickedPanels(out.r13.panels.map((p) => p.id)); setSpans([]);
      setR15(null); setR16([]); setR17(null);
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  // r14 — selection language*: references into r13_2 panels and r12 spans, resolved to text with the storyboard's style.
  const r14: Selection[] = useMemo(() => {
    if (!r13_2) return [];
    const style = `Visual style: ${r13_2.style}. Palette: ${r13_2.palette.join(", ")}.`;
    const fromPanels = r13_2.panels.filter((p) => pickedPanels.includes(p.id))
      .map((p) => ({ id: p.id, source: "panel" as const, text: `${p.scene} ${style}`, caption: p.caption }));
    const fromStory = spans.map((s) => ({ id: s.id, source: "story" as const, text: `${s.text} ${style}`, caption: s.caption }));
    return [...fromPanels, ...fromStory];
  }, [r13_2, pickedPanels, spans]);

  function addHighlightedSpan() {
    const sel = window.getSelection();
    const text = sel?.toString().trim();
    if (!text || !storyRef.current || !sel?.anchorNode || !storyRef.current.contains(sel.anchorNode)) {
      setError("Highlight a passage in the story first."); return;
    }
    setError(null);
    setSpans([...spans, { id: `s${Date.now()}`, text, caption: firstWords(text) }]);
    sel.removeAllRanges();
  }

  async function illustrateOne(p: IllustrationPrompt) {
    setPending((s) => new Set(s).add(p.id));
    try {
      const { illustration } = await post<{ illustration: Illustration }>("/api/p3/illustrate", { prompt: p });
      setR16((prev) => { const rest = prev.filter((x) => x.id !== p.id); return [...rest, illustration].sort((a, b) => order(a.id) - order(b.id)); });
      return illustration;
    } catch (e) {
      const failed = { id: p.id, caption: p.caption, prompt: p.prompt, svg: "", error: (e as Error).message };
      setR16((prev) => [...prev.filter((x) => x.id !== p.id), failed].sort((a, b) => order(a.id) - order(b.id)));
      return failed;
    } finally {
      setPending((s) => { const n = new Set(s); n.delete(p.id); return n; });
    }
    function order(id: string) { return prompts.findIndex((x) => x.id === id); }
  }
  let prompts: IllustrationPrompt[] = r15 ?? [];

  async function illustrateAll() {
    setBusy("illustrate"); setError(null); setR16([]); setR17(null);
    try {
      const out = await post<{ r15: IllustrationPrompt[] }>("/api/p3/compose-prompts", { r14 }); // [tool compose]
      prompts = out.r15;
      setR15(out.r15);
      const results = await Promise.all(out.r15.map(illustrateOne)); // [model_2 generate]~
      const ok = results.filter((r) => r.svg);
      setR17({ title: r13_2?.title ?? "Data comic", layout: ok.length > 3 ? "grid2" : "row", items: ok.map((r) => ({ illustrationId: r.id, caption: r.caption })) });
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  }

  const composedSvg = useMemo(() => (r17 ? buildCompositionSvg(r17, r16, r13_2?.palette ?? []) : ""), [r17, r16, r13_2]);

  function download() {
    const a = document.createElement("a");
    a.href = svgUri(composedSvg);
    a.download = `${(r17?.title || "data-comic").replace(/\W+/g, "-").toLowerCase()}.svg`;
    a.click();
  }

  const updPanel = (id: string, patch: Partial<Storyboard["panels"][number]>) =>
    r13_2 && setR13_2({ ...r13_2, panels: r13_2.panels.map((p) => (p.id === id ? { ...p, ...patch } : p)) });

  const moveItem = (i: number, d: number) => {
    if (!r17) return;
    const items = [...r17.items]; const j = i + d;
    if (j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
    setR17({ ...r17, items });
  };

  return (
    <div className="p3">
      <section className="panel">
        <h2>r11_2 · Insight</h2>
        <blockquote>{r11_2}</blockquote>
        <button className="primary" disabled={!!busy} onClick={generateStory}>{busy === "story" ? "Writing story…" : r12 ? "↻ Regenerate story & storyboard" : "Generate story & storyboard"}</button>
        {busy === "story" && <span className="spinner" />}
        {error && <p className="error">⚠ {error}</p>}
      </section>

      {r12 && r13_2 && (
        <div className="p3-grid">
          <section className="panel">
            <h2>r12 · Data story <em>artifact language</em></h2>
            <div className="story" ref={storyRef}>{r12.split(/\n\s*\n/).map((p, i) => <p key={i}>{p}</p>)}</div>
            <button className="ghost" onClick={addHighlightedSpan}>+ Add highlighted passage as a panel</button>
          </section>

          <section className="panel">
            <h2>r13 · Storyboard <em>artifact record</em> {JSON.stringify(r13_1) !== JSON.stringify(r13_2) && <span className="badge">edited (r13_2)</span>}</h2>
            <label className="field"><span>Title</span><input value={r13_2.title} onChange={(e) => setR13_2({ ...r13_2, title: e.target.value })} /></label>
            <label className="field"><span>Style</span><input value={r13_2.style} onChange={(e) => setR13_2({ ...r13_2, style: e.target.value })} /></label>
            <div className="field"><span>Palette</span>
              <div className="row">
                {r13_2.palette.map((c, i) => (
                  <input key={i} type="color" value={c.length === 7 ? c : "#888888"} onChange={(e) => setR13_2({ ...r13_2, palette: r13_2.palette.map((x, j) => (j === i ? e.target.value : x)) })} />
                ))}
              </div>
            </div>
            {r13_2.panels.map((p) => (
              <div key={p.id} className={pickedPanels.includes(p.id) ? "sb-panel picked" : "sb-panel"}>
                <label className="pick">
                  <input type="checkbox" checked={pickedPanels.includes(p.id)} onChange={(e) => setPickedPanels(e.target.checked ? [...pickedPanels, p.id] : pickedPanels.filter((x) => x !== p.id))} />
                  {p.id}
                </label>
                <input value={p.caption} placeholder="caption" onChange={(e) => updPanel(p.id, { caption: e.target.value })} />
                <textarea rows={2} value={p.scene} placeholder="scene" onChange={(e) => updPanel(p.id, { scene: e.target.value })} />
                <button className="ghost small" onClick={() => { setR13_2({ ...r13_2, panels: r13_2.panels.filter((x) => x.id !== p.id) }); setPickedPanels(pickedPanels.filter((x) => x !== p.id)); }}>Remove panel</button>
              </div>
            ))}
            <div className="row">
              <button className="ghost" onClick={() => { const id = `p${Date.now() % 100000}`; setR13_2({ ...r13_2, panels: [...r13_2.panels, { id, caption: "", scene: "" }] }); }}>+ Add panel</button>
              <button className="ghost" disabled={JSON.stringify(r13_1) === JSON.stringify(r13_2)} onClick={() => setR13_2(r13_1)}>Revert to generated</button>
            </div>
          </section>

          <section className="panel">
            <h2>r14 · Selected passages <em>selection language*</em></h2>
            {r14.length === 0 && <p className="muted">Tick panels or add highlighted story passages.</p>}
            <ol className="selections">
              {r14.map((s) => (
                <li key={s.id}>
                  <span className="badge">{s.source}</span> {firstWords(s.text, 20)}
                  {s.source === "story" && (
                    <>
                      <input value={s.caption} onChange={(e) => setSpans(spans.map((x) => (x.id === s.id ? { ...x, caption: e.target.value } : x)))} />
                      <button className="ghost small" onClick={() => setSpans(spans.filter((x) => x.id !== s.id))}>✕</button>
                    </>
                  )}
                </li>
              ))}
            </ol>
            <button className="primary" disabled={!!busy || r14.length === 0} onClick={illustrateAll}>{busy === "illustrate" ? "Illustrating…" : `Illustrate ${r14.length} passage${r14.length === 1 ? "" : "s"}`}</button>
          </section>
        </div>
      )}

      {r15 && (
        <section className="panel">
          <h2>r16 · Illustrations <em>artifact visual*</em></h2>
          <details><summary className="muted">r15 · Illustration prompts (instruction language*)</summary>
            {r15.map((p) => <pre key={p.id} className="prompt">{p.prompt}</pre>)}
          </details>
          <div className="gallery">
            {r15.map((p) => {
              const ill = r16.find((x) => x.id === p.id);
              const inComp = r17?.items.some((x) => x.illustrationId === p.id);
              return (
                <figure key={p.id} className="tile">
                  {pending.has(p.id) ? <div className="placeholder"><span className="spinner" /> drawing…</div>
                    : ill?.svg ? <img src={svgUri(ill.svg)} alt={p.caption} />
                    : <div className="placeholder error">{ill?.error ?? "not drawn"}</div>}
                  <figcaption>{p.caption}</figcaption>
                  <div className="row">
                    <button className="ghost small" disabled={pending.has(p.id)} onClick={() => illustrateOne(p)}>↻ Regenerate</button>
                    {r17 && ill?.svg && (
                      <button className="ghost small" onClick={() => setR17({ ...r17, items: inComp ? r17.items.filter((x) => x.illustrationId !== p.id) : [...r17.items, { illustrationId: p.id, caption: p.caption }] })}>
                        {inComp ? "− Remove from strip" : "+ Add to strip"}
                      </button>
                    )}
                  </div>
                </figure>
              );
            })}
          </div>
        </section>
      )}

      {r17 && (
        <section className="panel">
          <h2>r17 · Composed comic <em>artifact visual</em></h2>
          <div className="compose-controls">
            <label className="field"><span>Title</span><input value={r17.title} onChange={(e) => setR17({ ...r17, title: e.target.value })} /></label>
            <label className="field"><span>Layout</span>
              <select value={r17.layout} onChange={(e) => setR17({ ...r17, layout: e.target.value as Composition["layout"] })}>
                <option value="row">Strip (one row)</option><option value="grid2">Grid (2 columns)</option><option value="column">Column</option>
              </select>
            </label>
            <ol className="comp-items">
              {r17.items.map((it, i) => (
                <li key={it.illustrationId}>
                  <button className="ghost small" onClick={() => moveItem(i, -1)}>↑</button>
                  <button className="ghost small" onClick={() => moveItem(i, 1)}>↓</button>
                  <input value={it.caption} onChange={(e) => setR17({ ...r17, items: r17.items.map((x, j) => (j === i ? { ...x, caption: e.target.value } : x)) })} />
                </li>
              ))}
            </ol>
            <button className="primary" disabled={!r17.items.length} onClick={download}>Download SVG</button>
          </div>
          {r17.items.length > 0 && <img className="composed" src={svgUri(composedSvg)} alt={r17.title} />}
        </section>
      )}
    </div>
  );
}
