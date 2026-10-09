// Process 3: r7 → [human specify] → r8 → [model_1 generate]~ → r9 → [model_1 expand]~ → r10* → [model_2 generate]~ → r11*
// Process 4: r11* + r10* → [human select] → r12 + r13 → [human modify] → r13_2 → [model_2 generate]~ → r14
import { useState } from "react";
import { post, svgUrl } from "../api";
import { Empty, Panel, Status, StepButton } from "../components/Step";
import { useProject, useStep } from "../store";
import { last, type Illustration, type StyleSpec } from "../../shared/types";

const DEFAULT_STYLE: StyleSpec = { audience: "general public", tone: "neutral", length: "short", visualStyle: "flat", palette: "warm yellow, teal and navy" };

async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

export function StoryView() {
  const { project, update } = useProject();
  const { busy, error, run } = useStep();
  const outline = last(project.outlineVersions);
  const style = project.style ?? DEFAULT_STYLE;
  const [selected, setSelected] = useState<string | null>(null); // r12 (by id)
  const [editPrompt, setEditPrompt] = useState(""); // r13_1 → r13_2
  const [pending, setPending] = useState<Set<string>>(new Set());

  if (!outline) return <div className="view"><Empty>Build a story outline first.</Empty></div>;

  const setStyle = (patch: Partial<StyleSpec>) => update({ style: { ...style, ...patch } });

  const generateScript = async () => {
    const r9 = await post<string>("/api/p3/script", { outline, style });
    update({ style, script: r9 });
    return r9;
  };
  const expand = async (r9 = project.script) => {
    const r10 = await post<{ sectionId: string; prompt: string }[]>("/api/p3/expand", { script: r9, outline, style });
    update({ imagePrompts: r10.map((p) => p.prompt) });
    return r10;
  };
  const illustrate = async (prompts: { sectionId: string; prompt: string }[]) => {
    setPending(new Set(prompts.map((p) => p.sectionId)));
    const r11 = await pool(prompts, 3, async (p) => {
      const svg = await post<string>("/api/p3/illustrate", { prompt: p.prompt }).catch(() => "");
      setPending((s) => { const n = new Set(s); n.delete(p.sectionId); return n; });
      return { id: `img-${p.sectionId}-${Date.now()}`, sectionId: p.sectionId, prompt: p.prompt, svg } as Illustration;
    });
    update({ illustrations: r11.filter((i) => i.svg) });
    if (r11.some((i) => !i.svg)) throw new Error(`${r11.filter((i) => !i.svg).length} illustration(s) failed — regenerate them individually`);
  };
  const currentPrompts = () => outline.sections.map((s, i) => ({ sectionId: s.id, prompt: project.imagePrompts[i] ?? s.heading }));

  const runAll = () => run("process 3", async () => {
    const r9 = await generateScript();
    const r10 = await expand(r9);
    await illustrate(r10);
  });

  const regenerateOne = (ill: Illustration) => run("model_2 generate", async () => {
    const svg = await post<string>("/api/p3/illustrate", { prompt: ill.prompt });
    update((p) => ({ illustrations: p.illustrations.map((x) => (x.id === ill.id ? { ...x, svg } : x)) }));
  });

  const sel = project.illustrations.find((i) => i.id === selected);
  const selVariants = project.variants.filter((v) => v.baseId === selected);

  return (
    <div className="view">
      <div className="cols">
        <Panel title="Style" rep="r8">
          <div className="form-grid">
            <label>Audience<input value={style.audience} onChange={(e) => setStyle({ audience: e.target.value })} /></label>
            <label>Tone<select value={style.tone} onChange={(e) => setStyle({ tone: e.target.value as StyleSpec["tone"] })}>{["neutral", "dramatic", "playful", "formal"].map((t) => <option key={t}>{t}</option>)}</select></label>
            <label>Length<div className="seg">{(["short", "medium", "long"] as const).map((l) => <button key={l} className={style.length === l ? "on" : ""} onClick={() => setStyle({ length: l })}>{l}</button>)}</div></label>
            <label>Visual style<select value={style.visualStyle} onChange={(e) => setStyle({ visualStyle: e.target.value as StyleSpec["visualStyle"] })}>{["flat", "line-art", "isometric", "paper-cut"].map((t) => <option key={t}>{t}</option>)}</select></label>
            <label>Palette<input value={style.palette} onChange={(e) => setStyle({ palette: e.target.value })} /></label>
          </div>
          <div className="toolbar">
            <button className="primary" disabled={!!busy} onClick={runAll}>▶ Script + illustrations (process 3)</button>
          </div>
          <div className="toolbar">
            <StepButton op="model_1 generate" generative label="Script" busy={busy} onClick={() => run("model_1 generate", async () => { await generateScript(); })} />
            <StepButton op="model_1 expand" generative label="Image prompts" busy={busy} disabled={!project.script} onClick={() => run("model_1 expand", async () => { await expand(); })} />
            <StepButton op="model_2 generate" generative label="Illustrations" busy={busy} disabled={!project.imagePrompts.length} onClick={() => run("model_2 generate", () => illustrate(currentPrompts()))} />
          </div>
          <Status busy={busy} error={error} />
        </Panel>
        <Panel title="Narration script" rep="r9">
          {project.script ? <p className="script">{project.script}</p> : <Empty>Not written yet.</Empty>}
        </Panel>
      </div>

      <Panel title="Illustrations" rep="r10* → r11*">
        {outline.sections.length === 0 && <Empty>No sections.</Empty>}
        <div className="gallery">
          {outline.sections.map((s, i) => {
            const ill = project.illustrations.find((x) => x.sectionId === s.id);
            return (
              <figure key={s.id} className={`card ${ill && ill.id === selected ? "selected" : ""}`} onClick={() => { if (ill) { setSelected(ill.id); setEditPrompt(ill.prompt); } }}>
                <div className="thumb">
                  {pending.has(s.id) ? <span className="spinner big" /> : ill ? <img src={svgUrl(ill.svg)} alt={ill.prompt} /> : <span className="muted">no image</span>}
                </div>
                <figcaption>
                  <b>{s.heading}</b>
                  <small>{project.imagePrompts[i] ?? "—"}</small>
                  {ill && <button className="ghost" disabled={!!busy} onClick={(e) => { e.stopPropagation(); regenerateOne(ill); }}>↻ regenerate</button>}
                </figcaption>
              </figure>
            );
          })}
        </div>
      </Panel>

      {sel && (
        <Panel title="Refine selected illustration" rep="r12 + r13 → r14" actions={<button className="ghost" onClick={() => setSelected(null)}>close</button>}>
          <div className="cols">
            <div>
              <div className="thumb large"><img src={svgUrl(sel.svg)} alt="selected" /></div>
              <label className="field">Prompt (r13 — edit to make r13_2)<textarea rows={4} value={editPrompt} onChange={(e) => setEditPrompt(e.target.value)} /></label>
              <StepButton op="model_2 generate" generative label="Generate variant" busy={busy} disabled={!editPrompt.trim()} onClick={() => run("model_2 generate", async () => {
                const svg = await post<string>("/api/p3/illustrate", { prompt: editPrompt });
                update((p) => ({ variants: [...p.variants, { id: `v${Date.now()}`, baseId: sel.id, prompt: editPrompt, svg }] }));
              })} />
            </div>
            <div>
              <h4>Variants (r14)</h4>
              {selVariants.length === 0 && <Empty>No variants yet.</Empty>}
              <div className="gallery small">
                {selVariants.map((v) => (
                  <figure key={v.id} className="card">
                    <div className="thumb"><img src={svgUrl(v.svg)} alt={v.prompt} /></div>
                    <figcaption><small>{v.prompt}</small>
                      <a className="ghost" download={`${v.id}.svg`} href={svgUrl(v.svg)}>download</a>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}
