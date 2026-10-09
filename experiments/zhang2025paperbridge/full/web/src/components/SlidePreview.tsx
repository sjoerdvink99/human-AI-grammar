// Editable slide draft. Geometry comes from shared/slideLayout.ts, the same layout the .pptx export uses.
import { slideLayout, SLIDE_H, SLIDE_W, type Box } from "../../../shared/slideLayout.ts";
import type { Slide } from "../../../shared/types.ts";
import { PALETTE } from "./MiniDiagram.tsx";

const pos = (b: Box) => ({
  left: `${(b.x / SLIDE_W) * 100}%`,
  top: `${(b.y / SLIDE_H) * 100}%`,
  width: `${(b.w / SLIDE_W) * 100}%`,
  height: `${(b.h / SLIDE_H) * 100}%`,
});
/** font size in points → container-relative units (slide is 13.333in wide) */
const pt = (n: number) => `${((n / 72) / SLIDE_W) * 100}cqw`;

export function SlidePreview({ slide, onChange }: { slide: Slide; onChange?: (s: Slide) => void }) {
  const L = slideLayout(slide);
  const ro = !onChange;
  const set = (patch: Partial<Slide>) => onChange?.({ ...slide, ...patch });
  return (
    <div className="slide" style={{ aspectRatio: `${SLIDE_W} / ${SLIDE_H}` }}>
      <svg className="slide-lines" viewBox={`0 0 ${SLIDE_W} ${SLIDE_H}`} preserveAspectRatio="none">
        <defs>
          <marker id="sarr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="#8A93A6" />
          </marker>
        </defs>
        {L.connectors.map((c, i) => (
          <line key={i} x1={c.from[0]} y1={c.from[1]} x2={c.to[0]} y2={c.to[1]} stroke="#8A93A6" strokeWidth={0.025}
            markerEnd={c.arrow ? "url(#sarr)" : undefined} />
        ))}
      </svg>
      <textarea className="s-text" readOnly={ro} style={{ ...pos(L.title), fontSize: pt(26), fontWeight: 700 }} value={slide.title}
        onChange={(e) => set({ title: e.target.value })} aria-label="Slide title" />
      {L.contribution && (
        <textarea className="s-text" readOnly={ro} style={{ ...pos(L.contribution), fontSize: pt(16), fontStyle: "italic" }}
          value={slide.contribution ?? ""} onChange={(e) => set({ contribution: e.target.value })} aria-label="Contribution" />
      )}
      {L.narration && (
        <textarea className="s-text" readOnly={ro} style={{ ...pos(L.narration), fontSize: pt(18) }} value={slide.narration ?? ""}
          onChange={(e) => set({ narration: e.target.value })} aria-label="Narration" />
      )}
      {(slide.clusters ?? []).map((c, i) => {
        const b = L.clusters[i];
        if (!b) return null;
        const color = PALETTE[i % PALETTE.length];
        const upd = (patch: Partial<typeof c>) =>
          set({ clusters: slide.clusters!.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
        return (
          <div key={i} className="s-cluster" style={{ ...pos(b), borderColor: color }}>
            <textarea readOnly={ro} rows={1} style={{ color, fontSize: pt(14) }} value={c.theme} onChange={(e) => upd({ theme: e.target.value })} aria-label="Theme" />
            <textarea readOnly={ro} rows={2} style={{ fontSize: pt(10) }} value={c.description} onChange={(e) => upd({ description: e.target.value })} aria-label="Theme description" />
            <ul style={{ fontSize: pt(8) }}>{c.papers.map((p, k) => <li key={k}>{p}</li>)}</ul>
          </div>
        );
      })}
      {L.illustration && slide.illustrationSvg && (
        <img className="s-ill" style={pos(L.illustration)} alt="Generated illustration"
          src={`data:image/svg+xml;utf8,${encodeURIComponent(slide.illustrationSvg)}`} />
      )}
    </div>
  );
}
