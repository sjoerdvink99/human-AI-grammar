// concept_view: words positioned and grouped by concept (tool_4 translate), with selection (process 3)
import * as d3 from 'd3';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ConceptNode, EditRequest, Region, WorkspaceView } from '../../../shared/types';
import ContextMenu, { orderedConcepts } from './ContextMenu';
import { declutter } from '../layout';

interface Props {
  view: WorkspaceView;
  selectedWords: string[];
  onSelectWords: (w: string[]) => void;
  onEdit: (e: EditRequest) => void;
  highlightWords: string[]; // document_keywords of the selected document
  topicWords: string[]; // keywords of the selected topic
  targetRegion: Region | null; // process 4
  recommendationWords: string[];
}

const MARGIN = 40;
const MARGIN_TOP = 70;
const OUTLINE_W = 210;

function allWords(nodes: ConceptNode[], id: string): string[] {
  const kids = nodes.filter((n) => n.parentId === id);
  const n = nodes.find((x) => x.id === id);
  return [...(n?.words ?? []), ...kids.flatMap((k) => allWords(nodes, k.id))];
}

export default function ConceptView({
  view,
  selectedWords,
  onSelectWords,
  onEdit,
  highlightWords,
  topicWords,
  targetRegion,
  recommendationWords,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [transform, setTransform] = useState(d3.zoomIdentity);
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const [lasso, setLasso] = useState<[number, number][] | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [showOutline, setShowOutline] = useState(true);
  // animate word movement only when a new projection arrives (process 5), not on resize or first draw
  const [animate, setAnimate] = useState(false);
  const firstProjection = useRef(view.projectionVersion);
  useEffect(() => {
    if (view.projectionVersion === firstProjection.current) return;
    setAnimate(true);
    const t = window.setTimeout(() => setAnimate(false), 1200);
    return () => window.clearTimeout(t);
  }, [view.projectionVersion]);

  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // zoom & pan (shift-drag is reserved for lasso selection)
  useEffect(() => {
    const svg = d3.select(svgRef.current!);
    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.4, 8])
      .filter((e) => (e.type === 'wheel' || !e.shiftKey) && !e.button)
      .on('zoom', (e) => setTransform(e.transform));
    zoomRef.current = zoom;
    svg.call(zoom).on('dblclick.zoom', null);
  }, []);

  // scales: fixed per projection so positions animate smoothly between projections
  const { sx, sy } = useMemo(() => {
    const pts = Object.values(view.wordPositions);
    const xs = d3.extent(pts, (p) => p.x) as [number, number];
    const ys = d3.extent(pts, (p) => p.y) as [number, number];
    const span = Math.max(xs[1] - xs[0], ys[1] - ys[0], 1e-6);
    const left = showOutline ? OUTLINE_W : MARGIN;
    const k = Math.min((size.w - left - MARGIN) / (xs[1] - xs[0] || span), (size.h - MARGIN - MARGIN_TOP) / (ys[1] - ys[0] || span));
    const cx = (xs[0] + xs[1]) / 2;
    const cy = (ys[0] + ys[1]) / 2;
    return {
      sx: (x: number) => (size.w + left - MARGIN) / 2 + (x - cx) * k,
      sy: (y: number) => (size.h + MARGIN_TOP - MARGIN) / 2 + (y - cy) * k,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.projectionVersion, size.w, size.h, showOutline]);

  const owner = useMemo(() => {
    const m = new Map<string, ConceptNode>();
    for (const n of view.conceptHierarchy) for (const w of n.words) m.set(w, n);
    return m;
  }, [view.conceptHierarchy]);

  const selected = useMemo(() => new Set(selectedWords), [selectedWords]);
  const highlighted = useMemo(() => new Set(highlightWords), [highlightWords]);
  const topicSet = useMemo(() => new Set(topicWords), [topicWords]);
  const recSet = useMemo(() => new Set(recommendationWords), [recommendationWords]);

  const words = view.keywords.filter((w) => view.wordPositions[w]);
  const fontSize = (w: string) => (owner.has(w) ? 10 + 5 * (view.descriptorScores[w] ?? 0) : 9 + 2 * (view.descriptorScores[w] ?? 0));
  // label positions in screen space: projected position, decluttered at the current zoom level
  const zoomK = Math.round(transform.k * 4) / 4;
  const placed = useMemo(
    () =>
      declutter(
        words.map((w) => {
          const f = fontSize(w) / zoomK;
          return { id: w, x: sx(view.wordPositions[w].x), y: sy(view.wordPositions[w].y), w: f * 0.56 * w.length + 3 / zoomK, h: f * 1.05 };
        }),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view.wordPositions, view.keywords, sx, sy, zoomK, owner],
  );
  const px = (w: string) => placed.get(w)?.x ?? sx(view.wordPositions[w].x);
  const py = (w: string) => placed.get(w)?.y ?? sy(view.wordPositions[w].y);

  // hulls per concept node
  const hulls = useMemo(() => {
    return orderedConcepts(view.conceptHierarchy).map(({ node, depth }) => {
      const ws = allWords(view.conceptHierarchy, node.id).filter((w) => view.wordPositions[w]);
      const pad = (depth === 0 ? 12 : 8) / zoomK;
      const pts: [number, number][] = ws.flatMap((w) => {
        const x = px(w);
        const y = py(w);
        return [
          [x - pad * 1.6, y - pad],
          [x + pad * 1.6, y - pad],
          [x - pad * 1.6, y + pad * 0.6],
          [x + pad * 1.6, y + pad * 0.6],
        ] as [number, number][];
      });
      const hull = pts.length >= 3 ? d3.polygonHull(pts) : null;
      const cx = d3.mean(ws, (w) => px(w)) ?? 0;
      const cy = d3.min(ws, (w) => py(w)) ?? 0;
      return { node, depth, hull, cx, cy, count: ws.length };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.conceptHierarchy, placed]);

  // guided tour: zoom to the target region
  useEffect(() => {
    if (!targetRegion || !zoomRef.current) return;
    const x0 = sx(targetRegion.x0);
    const x1 = sx(targetRegion.x1);
    const y0 = sy(targetRegion.y0);
    const y1 = sy(targetRegion.y1);
    const k = Math.min(3, 0.8 * Math.min(size.w / Math.max(1, x1 - x0), size.h / Math.max(1, y1 - y0)));
    const t = d3.zoomIdentity.translate(size.w / 2, size.h / 2).scale(Math.max(0.8, k)).translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
    d3.select(svgRef.current!).transition().duration(700).call(zoomRef.current.transform, t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetRegion?.x0, targetRegion?.y0, targetRegion?.x1, targetRegion?.y1]);

  const toLocal = (e: React.MouseEvent): [number, number] => {
    const r = svgRef.current!.getBoundingClientRect();
    return transform.invert([e.clientX - r.left, e.clientY - r.top]);
  };

  const onMouseDown = (e: React.MouseEvent) => {
    if (!e.shiftKey || e.button !== 0) return;
    setLasso([toLocal(e)]);
  };
  const onMouseMove = (e: React.MouseEvent) => {
    if (lasso) setLasso([...lasso, toLocal(e)]);
  };
  const justLassoed = useRef(false);
  const onMouseUp = () => {
    if (!lasso) return;
    if (lasso.length > 3) {
      justLassoed.current = true; // the click that follows this mouseup must not clear the selection
      const inside = words.filter((w) => d3.polygonContains(lasso, [px(w), py(w)]));
      onSelectWords([...new Set([...selectedWords, ...inside])]);
    }
    setLasso(null);
  };

  const clickWord = (e: React.MouseEvent, w: string) => {
    e.stopPropagation();
    if (e.shiftKey || e.metaKey || e.ctrlKey) onSelectWords(selected.has(w) ? selectedWords.filter((x) => x !== w) : [...selectedWords, w]);
    else onSelectWords(selected.has(w) && selectedWords.length === 1 ? [] : [w]);
  };

  const openMenu = (e: React.MouseEvent, w?: string) => {
    e.preventDefault();
    e.stopPropagation();
    let sel = selectedWords;
    if (w && !selected.has(w)) {
      sel = [w];
      onSelectWords(sel);
    }
    if (!sel.length) return;
    const r = wrapRef.current!.getBoundingClientRect();
    setMenu({ x: Math.min(e.clientX - r.left, size.w - 230), y: Math.min(e.clientY - r.top, size.h - 300) });
  };


  return (
    <div className="concept-view" ref={wrapRef} onClick={() => setMenu(null)}>
      <div className="view-title">
        Concept view
        <span className="muted"> · click / shift-click words, shift-drag to lasso, right-click for actions, scroll to zoom</span>
      </div>
      <svg
        ref={svgRef}
        width={size.w}
        height={size.h}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onClick={() => {
          if (justLassoed.current) justLassoed.current = false;
          else if (!lasso) onSelectWords([]);
        }}
        onContextMenu={(e) => openMenu(e)}
        className={`${lasso ? 'lassoing' : ''} ${animate ? 'animate' : ''}`}
      >
        <g transform={transform.toString()}>
          {hulls.map(({ node, depth, hull }) =>
            hull ? (
              <path
                key={node.id}
                d={`M${hull.map((p) => p.join(',')).join('L')}Z`}
                className="hull"
                vectorEffect="non-scaling-stroke"
                style={{
                  fill: node.color,
                  fillOpacity: depth === 0 ? 0.08 : 0.1,
                  stroke: node.color,
                  strokeDasharray: depth === 0 ? undefined : '4 3',
                }}
              />
            ) : null,
          )}
          {targetRegion && (
            <rect
              className="target-region"
              x={sx(targetRegion.x0)}
              y={sy(targetRegion.y0)}
              width={sx(targetRegion.x1) - sx(targetRegion.x0)}
              height={sy(targetRegion.y1) - sy(targetRegion.y0)}
              rx={10 / zoomK}
              vectorEffect="non-scaling-stroke"
            />
          )}
          {words.map((w) => {
            const o = owner.get(w);
            const cls = [
              'word',
              o ? '' : 'unassigned',
              selected.has(w) ? 'selected' : '',
              highlighted.has(w) ? 'doc-kw' : '',
              topicSet.has(w) ? 'topic-kw' : '',
              recSet.has(w) ? 'rec-kw' : '',
            ].join(' ');
            return (
              <text
                key={w}
                data-word={w}
                className={cls}
                style={{ transform: `translate(${px(w)}px, ${py(w)}px)`, fill: o ? o.color : undefined, fontSize: fontSize(w) / zoomK }}
                textAnchor="middle"
                dominantBaseline="middle"
                onClick={(e) => clickWord(e, w)}
                onContextMenu={(e) => openMenu(e, w)}
              >
                <title>{`${w}\nconcept: ${o?.name ?? '—'}\ndescriptiveness: ${(view.descriptorScores[w] ?? 0).toFixed(2)}`}</title>
                {w}
              </text>
            );
          })}
          {hulls.map(({ node, depth, cx, cy, count }) =>
            count ? (
              <text
                key={`label-${node.id}`}
                className={`concept-label depth-${Math.min(depth, 2)}`}
                x={cx}
                y={cy - (depth === 0 ? 22 : 13) / zoomK}
                textAnchor="middle"
                style={{ fill: node.color, fontSize: (depth === 0 ? 14 : 10) / zoomK, strokeWidth: 4 / zoomK }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectWords(allWords(view.conceptHierarchy, node.id));
                }}
              >
                {node.name}
              </text>
            ) : null,
          )}
          {lasso && <path className="lasso" d={`M${lasso.map((p) => p.join(',')).join('L')}Z`} />}
        </g>
      </svg>

      <div className={`outline ${showOutline ? '' : 'collapsed'}`} onClick={(e) => e.stopPropagation()}>
        <button className="link" onClick={() => setShowOutline(!showOutline)}>
          {showOutline ? '▾' : '▸'} Concept hierarchy
        </button>
        {showOutline &&
          orderedConcepts(view.conceptHierarchy).map(({ node, depth }) => (
            <div
              key={node.id}
              className="outline-row"
              style={{ paddingLeft: depth * 14 }}
              onClick={() => onSelectWords(allWords(view.conceptHierarchy, node.id))}
              onContextMenu={(e) => {
                e.preventDefault();
                const ws = allWords(view.conceptHierarchy, node.id);
                onSelectWords(ws);
                const r = wrapRef.current!.getBoundingClientRect();
                setMenu({ x: e.clientX - r.left, y: Math.min(e.clientY - r.top, size.h - 300) });
              }}
              title="Click to select the concept's words; right-click for actions"
            >
              <span className="dot" style={{ background: node.color }} />
              {node.name}
              <span className="muted"> {allWords(view.conceptHierarchy, node.id).length}</span>
            </div>
          ))}
      </div>

      {selectedWords.length > 0 && (
        <div className="selection-bar" onClick={(e) => e.stopPropagation()}>
          {selectedWords.length} selected: {selectedWords.slice(0, 8).join(', ')}
          {selectedWords.length > 8 ? '…' : ''}
          <button
            onClick={(e) => {
              const r = wrapRef.current!.getBoundingClientRect();
              setMenu({ x: e.clientX - r.left, y: Math.max(10, e.clientY - r.top - 300) });
            }}
          >
            Actions…
          </button>
          <button className="link" onClick={() => onSelectWords([])}>
            clear
          </button>
        </div>
      )}

      {menu && selectedWords.length > 0 && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          words={selectedWords}
          hierarchy={view.conceptHierarchy}
          onAction={onEdit}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
