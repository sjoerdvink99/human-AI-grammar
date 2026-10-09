import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import type { BrowserItem, ClusterLevel } from "../../../shared/types";
import { semanticZoomLevel, visibleIds } from "../../../shared/tools/semanticZoom";

interface Props {
  items: BrowserItem[];
  levels: ClusterLevel[];
  filteredIds: Set<string> | null; // filtered_images_1 -> browser_2
  selectedIds: string[]; // selected_images_1
  matchingIds: Set<string> | null; // matching_images_1 -> browser_4
  inspectedKeyword: string | null;
  onSelect: (ids: string[]) => void;
  onHover: (h: { item: BrowserItem; x: number; y: number } | null) => void;
  onKeywordClick: (k: string) => void;
  busy: boolean;
  hasRun: boolean;
}

/**
 * Image Browser View (browser_1..4): generated and retrieved images on the 2D
 * layout, with cluster hulls and recommended keywords. Zooming (exploration_region_1)
 * drives semantic zoom: finer cluster cut + more images per cluster.
 */
export function ImageBrowser(p: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [t, setT] = useState(d3.zoomIdentity); // exploration_region_1
  const [mode, setMode] = useState<"pan" | "brush">("pan");
  const [brush, setBrush] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const z = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.6, 16])
      .filter((ev) => mode === "pan" && !ev.button && !(ev.target as Element).closest?.(".kw, .img"))
      .on("zoom", (ev) => setT(ev.transform));
    zoomRef.current = z;
    d3.select(svgRef.current!).call(z).on("dblclick.zoom", null);
    return () => void d3.select(svgRef.current!).on(".zoom", null);
  }, [mode]);

  // reset view on a new layout
  useEffect(() => {
    if (zoomRef.current && svgRef.current) d3.select(svgRef.current).call(zoomRef.current.transform, d3.zoomIdentity);
  }, [p.items]);

  const S = Math.min(size.w, size.h) - 20;
  const ox = (size.w - S) / 2, oy = (size.h - S) / 2;
  const toScreen = (x: number, y: number): [number, number] => t.apply([ox + x * S, oy + y * S]);

  const { levelIndex } = semanticZoomLevel(t.k, p.levels);
  const level = p.levels[levelIndex];

  const always = useMemo(() => {
    const s = new Set<string>(p.selectedIds);
    p.items.forEach((i) => i.kind === "generated" && s.add(i.id));
    p.matchingIds?.forEach((id) => s.add(id));
    return s;
  }, [p.items, p.selectedIds, p.matchingIds]);

  const visible = useMemo(
    () => (showAll ? new Set(p.items.map((i) => i.id)) : visibleIds(p.levels, t.k, always)),
    [p.levels, t.k, always, showAll, p.items],
  );

  const inFilter = (id: string) => !p.filteredIds || p.filteredIds.has(id);
  const imgSize = Math.min(110, 34 * Math.sqrt(t.k));
  const itemById = new Map(p.items.map((i) => [i.id, i]));

  // Screen-space de-overlap of visible thumbnails (collision relaxation around their layout position)
  const placed = useMemo(() => {
    const nodes = p.items
      .filter((i) => visible.has(i.id) && inFilter(i.id))
      .map((i) => {
        const [tx, ty] = toScreen(i.x, i.y);
        const r = ((i.kind === "generated" ? 1.25 : 1) * imgSize) / 2 + 4;
        return { id: i.id, tx, ty, r, x: tx, y: ty };
      });
    const sim = d3
      .forceSimulation(nodes)
      .force("x", d3.forceX<(typeof nodes)[number]>((n) => n.tx).strength(0.15))
      .force("y", d3.forceY<(typeof nodes)[number]>((n) => n.ty).strength(0.15))
      .force("c", d3.forceCollide<(typeof nodes)[number]>((n) => n.r).strength(0.9))
      .stop();
    sim.tick(80);
    return new Map(nodes.map((n) => [n.id, [n.x, n.y, n.tx, n.ty] as const]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.items, visible, p.filteredIds, t, size, imgSize]);

  // brush selection in screen space ([human select] -> selected_images_1)
  function onPointerDown(e: React.PointerEvent) {
    if (mode !== "brush") return;
    const r = svgRef.current!.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    setBrush({ x0: x, y0: y, x1: x, y1: y });
    (e.target as Element).setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!brush) return;
    const r = svgRef.current!.getBoundingClientRect();
    setBrush({ ...brush, x1: e.clientX - r.left, y1: e.clientY - r.top });
  }
  function onPointerUp(e: React.PointerEvent) {
    if (!brush) return;
    const [xa, xb] = [Math.min(brush.x0, brush.x1), Math.max(brush.x0, brush.x1)];
    const [ya, yb] = [Math.min(brush.y0, brush.y1), Math.max(brush.y0, brush.y1)];
    const hit = p.items
      .filter((i) => inFilter(i.id))
      .filter((i) => {
        const [sx, sy] = toScreen(i.x, i.y);
        return sx >= xa && sx <= xb && sy >= ya && sy <= yb;
      })
      .map((i) => i.id);
    if (xb - xa > 4 || yb - ya > 4) p.onSelect(e.shiftKey ? [...new Set([...p.selectedIds, ...hit])] : hit);
    setBrush(null);
  }

  function clickImage(e: React.MouseEvent, id: string) {
    e.stopPropagation();
    if (e.shiftKey || e.metaKey || e.ctrlKey)
      p.onSelect(p.selectedIds.includes(id) ? p.selectedIds.filter((x) => x !== id) : [...p.selectedIds, id]);
    else p.onSelect(p.selectedIds.length === 1 && p.selectedIds[0] === id ? [] : [id]);
  }

  const hulls = level?.clusters.map((c) => {
    const pts = c.members
      .map((m) => itemById.get(m))
      .filter((i): i is BrowserItem => !!i && inFilter(i.id))
      .map((i) => toScreen(i.x, i.y));
    const hull = pts.length >= 3 ? d3.polygonHull(pts as [number, number][]) : null;
    return { c, hull, n: pts.length };
  });

  const selected = new Set(p.selectedIds);
  // draw order: dimmed first, generated & selected last
  const ordered = [...p.items].sort((a, b) => rank(a) - rank(b));
  function rank(i: BrowserItem) {
    return (selected.has(i.id) ? 4 : 0) + (i.kind === "generated" ? 2 : 0) + (p.matchingIds?.has(i.id) ? 1 : 0);
  }

  return (
    <div className="browser" ref={wrapRef}>
      <div className="toolbar">
        <strong>Image Browser</strong>
        <button className={mode === "pan" ? "on" : ""} onClick={() => setMode("pan")} title="Drag to pan, scroll to zoom">✋ Pan / zoom</button>
        <button className={mode === "brush" ? "on" : ""} onClick={() => setMode("brush")} title="Drag a rectangle to select images (shift adds)">▭ Brush select</button>
        <button onClick={() => zoomRef.current && d3.select(svgRef.current!).transition().call(zoomRef.current.scaleBy, 1.6)}>＋</button>
        <button onClick={() => zoomRef.current && d3.select(svgRef.current!).transition().call(zoomRef.current.scaleBy, 1 / 1.6)}>－</button>
        <button onClick={() => zoomRef.current && d3.select(svgRef.current!).transition().call(zoomRef.current.transform, d3.zoomIdentity)}>Reset</button>
        <label className="muted"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> show all images</label>
        <span className="muted">
          zoom {t.k.toFixed(1)}× · {level ? `${level.clusters.length} clusters` : ""} · {[...visible].filter(inFilter).length}/{p.items.length} images
          {p.filteredIds && ` · filter keeps ${p.filteredIds.size}`}
        </span>
        <span className="legend"><i className="lg gen" /> generated <i className="lg ret" /> retrieved <i className="lg sel" /> selected</span>
      </div>
      {!p.hasRun && <div className="empty">Enter a prompt and press <b>Generate</b>. Generated images and related creations from the database will be laid out here by similarity.</div>}
      {p.hasRun && p.busy && !p.items.length && <div className="empty">Generating and analysing… see progress in the prompt panel.</div>}
      <svg
        ref={svgRef}
        width={size.w}
        height={size.h - 34}
        className={mode}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <g className="hulls">
          {hulls?.map(({ c, hull }) => hull && <path key={c.id} d={`M${hull.join("L")}Z`} />)}
        </g>
        <g className="dots">
          {p.items.filter((i) => !visible.has(i.id) && inFilter(i.id)).map((i) => {
            const [x, y] = toScreen(i.x, i.y);
            return <circle key={i.id} cx={x} cy={y} r={2.5} className={p.matchingIds && !p.matchingIds.has(i.id) ? "dim" : ""} />;
          })}
        </g>
        <g>
          {ordered.filter((i) => placed.has(i.id)).map((i) => {
            const [x, y, tx, ty] = placed.get(i.id)!;
            const s = i.kind === "generated" ? imgSize * 1.25 : imgSize;
            const cls = ["img", i.kind, selected.has(i.id) ? "selected" : "", p.matchingIds ? (p.matchingIds.has(i.id) ? "match" : "dim") : ""].join(" ");
            return (
              <g key={i.id} className={cls} transform={`translate(${x - s / 2},${y - s / 2})`}
                onClick={(e) => clickImage(e, i.id)}
                onMouseMove={(e) => p.onHover({ item: i, x: e.clientX, y: e.clientY })}
                onMouseLeave={() => p.onHover(null)}>
                {Math.hypot(tx - x, ty - y) > s / 2 && <line className="leader" x1={s / 2} y1={s / 2} x2={tx - x + s / 2} y2={ty - y + s / 2} />}
                <rect className="frame" x={-3} y={-3} width={s + 6} height={s + 6} rx={4} />
                <image href={i.url} width={s} height={s} preserveAspectRatio="xMidYMid slice" />
              </g>
            );
          })}
        </g>
        <g className="kws">
          {level?.clusters.map((c) => {
            const [x, y] = toScreen(c.cx, c.cy);
            const kws = c.keywords.slice(0, t.k > 3 ? 3 : 2);
            if (!kws.length) return null;
            return (
              <g key={c.id} transform={`translate(${x},${y - imgSize / 2 - 6 - kws.length * 15})`}>
                {kws.map((k, j) => (
                  <text key={k.keyword} y={j * 15} className={`kw ${p.inspectedKeyword === k.keyword ? "active" : ""}`}
                    style={{ fontSize: 11 + 4 * k.importance }}
                    onClick={(e) => { e.stopPropagation(); p.onKeywordClick(k.keyword); }}>
                    {k.keyword}
                  </text>
                ))}
              </g>
            );
          })}
        </g>
        {brush && (
          <rect className="brushrect" x={Math.min(brush.x0, brush.x1)} y={Math.min(brush.y0, brush.y1)}
            width={Math.abs(brush.x1 - brush.x0)} height={Math.abs(brush.y1 - brush.y0)} />
        )}
      </svg>
    </div>
  );
}
