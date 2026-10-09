// r1 gallery. [human select] → r8 / r14 (click, ctrl/cmd-click, shift-click range, drag a box).
// Each tile shows r3 (known label), r9 (your label), r11 (rule label) and r13 (suggested) markers.
import { useMemo, useRef, useState } from "react";
import type { Project, Round } from "../../../shared/types.ts";

export type Filter = "all" | "suggested" | "unlabelled" | "uncovered" | "mismatch" | `label:${string}`;

interface Props {
  project: Project;
  round: Round | null;
  selection: Set<string>;
  setSelection: (s: Set<string>) => void;
  filter: Filter;
  colors: Record<string, string>;
}

export default function ImageGrid({ project, round, selection, setSelection, filter, colors }: Props) {
  const anchor = useRef<number | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number; additive: boolean } | null>(null);
  const sugg = useMemo(() => new Map((round?.suggestions ?? []).map((s) => [s.imageId, s])), [round]);
  const recById = useMemo(() => new Map(project.records.map((r) => [r.imageId, r])), [project.records]);

  const items = useMemo(() => {
    let list = project.images;
    const rl = round?.ruleLabels ?? {};
    const human = project.humanLabels;
    if (filter === "suggested") {
      const order = new Map((round?.suggestions ?? []).map((s, i) => [s.imageId, i]));
      list = list.filter((i) => order.has(i.id)).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    } else if (filter === "unlabelled") list = list.filter((i) => human[i.id] === undefined);
    else if (filter === "uncovered") list = list.filter((i) => rl[i.id] === "?");
    else if (filter === "mismatch")
      list = list.filter((i) => {
        const ref = human[i.id] ?? project.labels.gold[i.id];
        return ref !== undefined && rl[i.id] !== undefined && rl[i.id] !== ref;
      });
    else if (filter.startsWith("label:")) {
      const l = filter.slice(6);
      list = list.filter((i) => rl[i.id] === l);
    }
    return list;
  }, [project, round, filter]);

  const click = (e: React.MouseEvent, idx: number, id: string) => {
    const next = new Set(e.metaKey || e.ctrlKey || e.shiftKey ? selection : []);
    if (e.shiftKey && anchor.current !== null) {
      const [a, b] = [Math.min(anchor.current, idx), Math.max(anchor.current, idx)];
      for (let i = a; i <= b; i++) next.add(items[i].id);
    } else if (e.metaKey || e.ctrlKey) {
      if (next.has(id)) next.delete(id);
      else next.add(id);
      anchor.current = idx;
    } else {
      if (!(selection.size === 1 && selection.has(id))) next.add(id);
      anchor.current = idx;
    }
    setSelection(next);
  };

  // Rubber-band selection.
  const onMouseDown = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest(".tile") || e.button !== 0) return;
    const r = gridRef.current!.getBoundingClientRect();
    const x = e.clientX - r.left + gridRef.current!.scrollLeft;
    const y = e.clientY - r.top + gridRef.current!.scrollTop;
    setBox({ x0: x, y0: y, x1: x, y1: y, additive: e.metaKey || e.ctrlKey || e.shiftKey });
  };
  const onMouseMove = (e: React.MouseEvent) => {
    if (!box) return;
    const r = gridRef.current!.getBoundingClientRect();
    setBox({ ...box, x1: e.clientX - r.left + gridRef.current!.scrollLeft, y1: e.clientY - r.top + gridRef.current!.scrollTop });
  };
  const onMouseUp = () => {
    if (!box) return;
    const [l, rgt, t, b] = [Math.min(box.x0, box.x1), Math.max(box.x0, box.x1), Math.min(box.y0, box.y1), Math.max(box.y0, box.y1)];
    if (rgt - l < 4 && b - t < 4) {
      if (!box.additive) setSelection(new Set());
      setBox(null);
      return;
    }
    const next = new Set(box.additive ? selection : []);
    gridRef.current!.querySelectorAll<HTMLElement>(".tile").forEach((el) => {
      const x = el.offsetLeft,
        y = el.offsetTop;
      if (x + el.offsetWidth > l && x < rgt && y + el.offsetHeight > t && y < b) next.add(el.dataset.id!);
    });
    setSelection(next);
    setBox(null);
  };

  if (!project.images.length)
    return (
      <div className="empty">
        <p>No images yet.</p>
        <p>Upload dataset images in the setup panel, or click <b>Load demo</b>.</p>
      </div>
    );

  return (
    <div className="grid" ref={gridRef} onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseUp={onMouseUp} onMouseLeave={onMouseUp}>
      {items.map((img, idx) => {
        const human = project.humanLabels[img.id];
        const gold = project.labels.gold[img.id];
        const ruleLabel = round?.ruleLabels[img.id];
        const s = sugg.get(img.id);
        const rec = recById.get(img.id);
        const wrong = ruleLabel && ruleLabel !== "?" && (human ?? gold) !== undefined && ruleLabel !== (human ?? gold);
        return (
          <figure
            key={img.id}
            data-id={img.id}
            className={`tile${selection.has(img.id) ? " selected" : ""}${s ? " suggested" : ""}`}
            onClick={(e) => click(e, idx, img.id)}
            title={`${img.name}${s ? `\nSuggested: ${s.detail}` : ""}${rec?.issues ? `\nExtraction issues: ${rec.issues.join("; ")}` : ""}`}
          >
            <img src={`/images/${img.file}`} alt={img.name} draggable={false} loading="lazy" />
            {s && <span className="flag" title={s.detail}>!</span>}
            {rec?.issues && <span className="issue" title={rec.issues.join("\n")}>⚠</span>}
            <figcaption>
              {ruleLabel !== undefined && (
                <span className={`badge rule${wrong ? " wrong" : ""}`} style={{ borderColor: colors[ruleLabel] ?? "#aaa" }} title="label from rules">
                  ⚙ {ruleLabel}
                </span>
              )}
              {human && (
                <span className="badge human" style={{ background: colors[human] }} title="your label">
                  ✎ {human}
                </span>
              )}
              {gold && !human && (
                <span className="badge gold" style={{ color: colors[gold] }} title="known label">
                  ● {gold}
                </span>
              )}
            </figcaption>
          </figure>
        );
      })}
      {items.length === 0 && <div className="empty">No images match this filter.</div>}
      {box && (
        <div
          className="rubber"
          style={{
            left: Math.min(box.x0, box.x1),
            top: Math.min(box.y0, box.y1),
            width: Math.abs(box.x1 - box.x0),
            height: Math.abs(box.y1 - box.y0),
          }}
        />
      )}
    </div>
  );
}
