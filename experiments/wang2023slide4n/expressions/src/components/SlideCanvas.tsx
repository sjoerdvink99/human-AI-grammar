// The slide (artifact visual) with direct editing: [human modify] slide_1 -> slide_2 / manual_slide_1 -> manual_slide_2
import { useEffect, useRef, useState } from "react";
import type { Notebook, Slide, SlideElement } from "../types";
import { sanitizeTableHtml } from "../pipeline/notebook";
import { outputToElement } from "../pipeline/process2";
import { uid } from "../pipeline/util";

interface Props {
  slide: Slide;
  editable: boolean;
  notebook?: Notebook | null;
  onChange?: (slide: Slide, note: string) => void;
  onShowCells?: (cellIds: string[]) => void;
}

type Drag = { id: string; mode: "move" | "resize"; sx: number; sy: number; el: SlideElement };

export function SlideCanvas({ slide, editable, notebook, onChange, onShowCells }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [live, setLive] = useState<Slide>(slide);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [picker, setPicker] = useState<string | null>(null);
  useEffect(() => setLive(slide), [slide]);
  const liveRef = useRef(live);
  liveRef.current = live;

  const commit = (s: Slide, note: string) => { setLive(s); onChange?.(s, note); };
  const patchEl = (id: string, patch: Partial<SlideElement>) =>
    ({ ...live, elements: live.elements.map((e) => (e.id === id ? ({ ...e, ...patch } as SlideElement) : e)) });

  useEffect(() => {
    if (!drag) return;
    const move = (ev: PointerEvent) => {
      const r = ref.current!.getBoundingClientRect();
      const dx = ((ev.clientX - drag.sx) / r.width) * 100, dy = ((ev.clientY - drag.sy) / r.height) * 100;
      const e = drag.el;
      const patch = drag.mode === "move"
        ? { x: clamp(e.x + dx, 0, 100 - e.w), y: clamp(e.y + dy, 0, 100 - e.h) }
        : { w: clamp(e.w + dx, 5, 100 - e.x), h: clamp(e.h + dy, 4, 100 - e.y) };
      setLive((s) => ({ ...s, elements: s.elements.map((x) => (x.id === e.id ? ({ ...x, ...patch } as SlideElement) : x)) }));
    };
    const up = () => {
      setDrag(null);
      const s = liveRef.current;
      const before = slide.elements.find((x) => x.id === drag.id), after = s.elements.find((x) => x.id === drag.id);
      if (before && after && (before.x !== after.x || before.y !== after.y || before.w !== after.w || before.h !== after.h))
        onChange?.(s, drag.mode === "move" ? "moved element" : "resized element");
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
  }, [drag]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if (!editable || !sel || editing) return;
      if ((ev.key === "Delete" || ev.key === "Backspace") && !(ev.target instanceof HTMLInputElement || ev.target instanceof HTMLTextAreaElement)) {
        ev.preventDefault();
        commit({ ...live, elements: live.elements.filter((e) => e.id !== sel) }, "deleted element");
        setSel(null);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const addElement = (kind: "text" | "bullets") => {
    const base = { id: uid(), x: 10, y: 40, w: 40, h: 20, sourceCellIds: [] };
    const el: SlideElement = kind === "text" ? { ...base, kind: "text", text: "New text" } : { ...base, kind: "bullets", items: [{ text: "New point", cellIds: [] }] };
    commit({ ...live, elements: [...live.elements, el] }, `added ${kind}`);
    setSel(el.id);
  };

  const notebookOutputs = notebook?.cells.flatMap((c) => c.outputs.filter((o) => o.kind === "image" || o.kind === "table").map((output) => ({ cellId: c.id, output }))) ?? [];

  return (
    <div className="slide-wrap">
      {editable && (
        <div className="slide-tools">
          <button onClick={() => addElement("text")}>+ Text</button>
          <button onClick={() => addElement("bullets")}>+ Bullets</button>
          {notebook && <button onClick={() => setPicker("new")}>+ Figure/table from notebook</button>}
          {sel && <button onClick={() => { commit({ ...live, elements: live.elements.filter((e) => e.id !== sel) }, "deleted element"); setSel(null); }}>Delete selected</button>}
          <span className="muted small">Drag to move · corner to resize · double-click to edit text</span>
        </div>
      )}
      <div ref={ref} className={`slide theme-${live.theme}`} onPointerDown={(e) => { if (e.target === ref.current) { setSel(null); setEditing(null); } }}>
        {live.elements.map((el) => (
          <div key={el.id} className={`el el-${el.kind} ${sel === el.id ? "sel" : ""}`}
            style={{ left: `${el.x}%`, top: `${el.y}%`, width: `${el.w}%`, height: `${el.h}%` }}
            onPointerDown={(ev) => {
              if (!editable || editing === el.id) return;
              setSel(el.id);
              setDrag({ id: el.id, mode: "move", sx: ev.clientX, sy: ev.clientY, el });
            }}
            onDoubleClick={() => {
              if (!editable) return;
              if (el.kind === "image" || el.kind === "table") setPicker(el.id);
              else setEditing(el.id);
            }}>
            <ElementBody el={el} editing={editable && editing === el.id}
              onDone={(patch) => { setEditing(null); if (patch) commit(patchEl(el.id, patch), "edited text"); }} />
            {editable && sel === el.id && el.sourceCellIds.length > 0 && onShowCells && (
              <button className="src-link" onPointerDown={(e) => e.stopPropagation()} onClick={() => onShowCells(el.sourceCellIds)}>
                cells {el.sourceCellIds.map((id) => (notebook?.cells.findIndex((c) => c.id === id) ?? -1) + 1).join(", ")}
              </button>
            )}
            {editable && sel === el.id && (
              <div className="handle" onPointerDown={(ev) => { ev.stopPropagation(); setDrag({ id: el.id, mode: "resize", sx: ev.clientX, sy: ev.clientY, el }); }} />
            )}
          </div>
        ))}
      </div>
      {picker && (
        <div className="picker" onClick={() => setPicker(null)}>
          <div className="picker-box" onClick={(e) => e.stopPropagation()}>
            <h4>Insert an output from the notebook</h4>
            {notebookOutputs.length === 0 && <p className="muted">The notebook has no figures or tables.</p>}
            <div className="picker-grid">
              {notebookOutputs.map((o, i) => (
                <button key={i} onClick={() => {
                  const target = live.elements.find((e) => e.id === picker);
                  const box = target ? { x: target.x, y: target.y, w: target.w, h: target.h } : { x: 50, y: 25, w: 40, h: 50 };
                  const el = outputToElement(o, box);
                  const elements = target ? live.elements.map((e) => (e.id === picker ? { ...el, id: e.id } : e)) : [...live.elements, el];
                  commit({ ...live, elements, sourceCellIds: [...new Set([...live.sourceCellIds, o.cellId])] }, "inserted output");
                  setPicker(null);
                }}>
                  {o.output.kind === "image" ? <img src={`data:${o.output.mime};base64,${o.output.data}`} alt="" /> : <span>table · cell {notebook!.cells.findIndex((c) => c.id === o.cellId) + 1}</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function ElementBody({ el, editing, onDone }: { el: SlideElement; editing: boolean; onDone: (patch: Partial<SlideElement> | null) => void }) {
  const [text, setText] = useState("");
  useEffect(() => {
    if (!editing) return;
    if (el.kind === "bullets") setText(el.items.map((i) => i.text).join("\n"));
    else if ("text" in el) setText(el.text);
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  if (editing && el.kind !== "image" && el.kind !== "table") {
    const finish = () => {
      if (el.kind === "bullets") {
        const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
        onDone({ items: lines.map((t, i) => {
          const prev = el.items.find((it) => it.text === t) ?? el.items[i];
          return { text: t, cellIds: prev?.cellIds ?? [], stale: prev?.text === t ? prev.stale : false };
        }) } as Partial<SlideElement>);
      } else onDone({ text } as Partial<SlideElement>);
    };
    return <textarea autoFocus className="el-edit" value={text} onChange={(e) => setText(e.target.value)} onBlur={finish}
      onKeyDown={(e) => { if (e.key === "Escape") onDone(null); if (e.key === "Enter" && el.kind === "title") { e.preventDefault(); finish(); } }}
      onPointerDown={(e) => e.stopPropagation()} />;
  }
  switch (el.kind) {
    case "title": return <h2 style={{ fontSize: el.text.length > 60 ? "2.8cqw" : el.text.length > 38 ? "3.4cqw" : undefined }}>{el.text || <span className="ph">{el.placeholder ?? "Title"}</span>}</h2>;
    case "text": return <p>{el.text || <span className="ph">{el.placeholder ?? "Text"}</span>}</p>;
    case "code": return <pre className="code">{el.text || <span className="ph">{el.placeholder}</span>}</pre>;
    case "outputText": return <pre className="out">{el.text}</pre>;
    case "bullets": return (
      <ul>{el.items.map((it, i) => (
        <li key={i} className={it.stale ? "stale" : ""} title={it.stale ? "The code behind this bullet changed — edit it or regenerate the slide" : undefined}>
          {it.text || <span className="ph">{el.placeholder ?? "Point"}</span>}
          {it.stale && <span className="stale-badge">outdated</span>}
        </li>
      ))}</ul>
    );
    case "image": return el.data ? <img src={`data:${el.mime};base64,${el.data}`} alt="" draggable={false} /> : <div className="ph box">{el.placeholder ?? "Figure"} — double-click to insert</div>;
    case "table": return <div className="tbl" dangerouslySetInnerHTML={{ __html: sanitizeTableHtml(el.html) }} />;
  }
}
