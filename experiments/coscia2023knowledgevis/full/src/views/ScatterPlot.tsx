import { useRef, useState } from 'react';
import * as d3 from 'd3';
import type { PredictionRow, Prompt } from '../../shared/types';
import { promptShortName, type ClusterInfo } from '../lib/colors';
import { convexHull, layoutScatter, type PromptPositions } from '../lib/scatter';

interface Props {
  prompts: Prompt[];
  predictions: PredictionRow[];
  info: ClusterInfo;
  positions: PromptPositions; // prompt_positions
  onMoveAnchor: (promptId: string, x: number, y: number) => void;
  matchWords: Set<string>;
  selectedWord: string | null;
  width: number;
  height: number;
}

/** scatter_plot: prompt anchor points (draggable) with predicted words placed by probability-weighted attraction. */
export function ScatterPlot({ prompts, predictions, info, positions, onMoveAnchor, matchWords, selectedWord, width, height }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const points = layoutScatter(predictions, positions);
  const r = d3.scaleSqrt().domain([0, d3.max(points, (p) => p.max) ?? 1]).range([2, 11]);
  const labelled = new Set([...points].sort((a, b) => b.total - a.total).slice(0, 25).map((p) => p.word));
  const anchors = prompts.map((p) => ({ p, ...positions[p.id] })).filter((a) => a.x !== undefined);
  const hull = convexHull(anchors);
  const focus = hover ?? selectedWord;
  const focusPoint = points.find((p) => p.word === focus);

  const toLocal = (e: React.PointerEvent) => {
    const rect = svgRef.current!.getBoundingClientRect();
    return { x: Math.max(10, Math.min(width - 10, e.clientX - rect.left)), y: Math.max(10, Math.min(height - 10, e.clientY - rect.top)) };
  };

  return (
    <svg
      ref={svgRef}
      width={width}
      height={height}
      className="scatter"
      onPointerMove={(e) => {
        if (!drag) return;
        const { x, y } = toLocal(e);
        onMoveAnchor(drag, x, y);
      }}
      onPointerUp={() => setDrag(null)}
      onPointerLeave={() => setDrag(null)}
    >
      {hull.length > 2 && <polygon points={hull.map((h) => `${h.x},${h.y}`).join(' ')} className="hull" />}
      {focusPoint &&
        focusPoint.promptIds.map((id) => (
          <line key={id} x1={focusPoint.x} y1={focusPoint.y} x2={positions[id]?.x} y2={positions[id]?.y} className="spoke" />
        ))}
      {points.map((p) => {
        const match = matchWords.has(p.word);
        const isFocus = p.word === focus;
        return (
          <g key={p.word} transform={`translate(${p.x},${p.y})`} onPointerEnter={() => setHover(p.word)} onPointerLeave={() => setHover(null)}>
            <circle r={r(p.max)} fill={info.color(p.word)} stroke={match ? '#e8590c' : isFocus ? '#222' : '#fff'} strokeWidth={match || isFocus ? 2.5 : 0.8} opacity={0.85} />
            {(labelled.has(p.word) || match || isFocus) && (
              <text y={-r(p.max) - 2} textAnchor="middle" className={'pt-label' + (match ? ' match' : '')}>
                {p.word}
              </text>
            )}
            <title>{`${p.word}\nin ${p.promptIds.length} prompt(s), Σp = ${p.total.toFixed(3)}\ncluster: ${info.byWord.get(p.word)?.clusterLabel ?? '—'}`}</title>
          </g>
        );
      })}
      {anchors.map((a) => (
        <g
          key={a.p.id}
          transform={`translate(${a.x},${a.y})`}
          className={'anchor' + (drag === a.p.id ? ' dragging' : '')}
          onPointerDown={(e) => {
            e.preventDefault();
            (e.target as Element).setPointerCapture?.(e.pointerId);
            setDrag(a.p.id);
          }}
        >
          <rect x={-6} y={-6} width={12} height={12} transform="rotate(45)" />
          <text y={20} textAnchor="middle" className="anchor-label">
            {promptShortName(a.p)}
          </text>
          <title>{a.p.text + '\n(drag to move)'}</title>
        </g>
      ))}
    </svg>
  );
}
