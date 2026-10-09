// Renders r1 (source chart). With regions (r9) it renders r10: r1 plus a highlight overlay
// (P2 tool_1 translate). Also exposes axis measurement used by tool_1 match.
import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react';
import type { Region, SvgDoc } from '../types';

export interface SourceChartHandle {
  measureAxis: (axis: 'x' | 'y') => Region | null;
}

const AXIS_SELECTORS: Record<'x' | 'y', string> = {
  x: '.x-axis, .axis--x, .axis-x, .xaxis, .x.axis, [class*="x-axis"], [class*="axis--x"], [class*="x_axis"]',
  y: '.y-axis, .axis--y, .axis-y, .yaxis, .y.axis, [class*="y-axis"], [class*="axis--y"], [class*="y_axis"]',
};

function prepare(svg: SvgDoc): { html: string; width: number; height: number } {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = doc.documentElement;
  const width = Number(root.getAttribute('width')) || 500;
  const height = Number(root.getAttribute('height')) || 300;
  if (!root.getAttribute('viewBox')) root.setAttribute('viewBox', `0 0 ${width} ${height}`);
  const vb = root.getAttribute('viewBox')!.split(/[\s,]+/).map(Number);
  root.setAttribute('width', '100%');
  root.removeAttribute('height');
  return { html: new XMLSerializer().serializeToString(root), width: vb[2] || width, height: vb[3] || height };
}

interface Props {
  svg: SvgDoc;
  regions?: Region[];
  caption?: string;
}

export const SourceChart = forwardRef<SourceChartHandle, Props>(function SourceChart({ svg, regions = [], caption }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const prepared = useMemo(() => {
    try { return prepare(svg); } catch { return null; }
  }, [svg]);

  useLayoutEffect(() => {
    if (host.current && prepared) host.current.innerHTML = prepared.html;
  }, [prepared]);

  useImperativeHandle(ref, () => ({
    measureAxis(axis) {
      const root = host.current?.querySelector('svg') as SVGSVGElement | null;
      if (!root) return null;
      let el = root.querySelector(AXIS_SELECTORS[axis]) as SVGGraphicsElement | null;
      if (!el) {
        // fallback: any group whose class mentions "axis", chosen by its shape
        const cands = Array.from(root.querySelectorAll('[class*="axis"]')) as SVGGraphicsElement[];
        el = cands.find((c) => {
          const b = c.getBBox();
          return axis === 'x' ? b.width >= b.height : b.height > b.width;
        }) ?? null;
      }
      if (!el) return null;
      const b = el.getBBox();
      const rootCtm = root.getScreenCTM();
      const elCtm = el.getScreenCTM();
      if (!rootCtm || !elCtm) return null;
      const m = rootCtm.inverse().multiply(elCtm);
      const pts = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      return { x: Math.min(...xs) - 2, y: Math.min(...ys) - 2, width: Math.max(...xs) - Math.min(...xs) + 4, height: Math.max(...ys) - Math.min(...ys) + 4 };
    },
  }), []);

  if (!prepared) return <div className="error">The source chart is not a valid SVG.</div>;
  return (
    <figure className="chart-figure">
      <div className="chart-stack">
        <div ref={host} className="chart-host" />
        {regions.length > 0 && (
          <svg className="chart-overlay" viewBox={`0 0 ${prepared.width} ${prepared.height}`} aria-hidden>
            <defs>
              <mask id="spotlight">
                <rect width={prepared.width} height={prepared.height} fill="white" />
                {regions.map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.width} height={r.height} fill="black" />)}
              </mask>
            </defs>
            <rect width={prepared.width} height={prepared.height} fill="rgba(255,255,255,0.72)" mask="url(#spotlight)" />
            {regions.map((r, i) => (
              <rect key={i} x={r.x} y={r.y} width={r.width} height={r.height} className="region" />
            ))}
          </svg>
        )}
      </div>
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
});

/** Plain rendering of an SVG string (used for r11 output preview). */
export function SvgView({ svg }: { svg: string }) {
  const html = useMemo(() => {
    try { return prepare(svg).html; } catch { return '<p>Invalid SVG</p>'; }
  }, [svg]);
  return <div className="chart-host" dangerouslySetInnerHTML={{ __html: html }} />;
}
