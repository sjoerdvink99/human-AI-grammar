// Process 6: tool translate (clusters + located annotations -> scrollbar_1), human select (navigation_target_1),
// tool translate (-> focused_page_1, done by the parent's onNavigate).
import { useEffect, useState } from 'react';
import type { Cluster, PageImage } from '../types';
import type { HighlightView } from './PageView';

interface Props {
  scroller: HTMLElement | null;
  pages: PageImage[];
  clusters: Cluster[];
  highlights: HighlightView[];
  showDownRated: boolean;
  onNavigate: (target: { page: number; y: number; annotationId?: string; clusterId?: string }) => void;
}

interface Layout { tops: number[]; heights: number[]; total: number; viewTop: number; viewH: number }

export default function AnnotatedScrollbar({ scroller, pages, clusters, highlights, showDownRated, onNavigate }: Props) {
  const [layout, setLayout] = useState<Layout | null>(null);

  useEffect(() => {
    if (!scroller) return;
    const measure = () => {
      const els = [...scroller.querySelectorAll<HTMLElement>('.page')];
      setLayout({
        tops: els.map((e) => e.offsetTop),
        heights: els.map((e) => e.offsetHeight),
        total: scroller.scrollHeight || 1,
        viewTop: scroller.scrollTop,
        viewH: scroller.clientHeight,
      });
    };
    measure();
    scroller.addEventListener('scroll', measure);
    const ro = new ResizeObserver(measure);
    ro.observe(scroller);
    return () => {
      scroller.removeEventListener('scroll', measure);
      ro.disconnect();
    };
  }, [scroller, pages.length]);

  if (!layout || !pages.length) return <div className="scrollbar" />;
  const frac = (page: number, y: number) => {
    const p = pages[page];
    const top = layout.tops[page] ?? 0;
    const h = layout.heights[page] ?? 0;
    return ((top + (y / p.height) * h) / layout.total) * 100;
  };

  return (
    <div
      className="scrollbar"
      title="Annotated scrollbar: click a mark to jump to it"
      onClick={(e) => {
        // click on the track: jump to that position
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const target = ((e.clientY - r.top) / r.height) * layout.total;
        let page = 0;
        layout.tops.forEach((t, k) => { if (t <= target) page = k; });
        const y = ((target - layout.tops[page]) / (layout.heights[page] || 1)) * pages[page].height;
        onNavigate({ page, y });
      }}
    >
      {pages.map((p) => (
        <div key={p.page} className="sb-page" style={{ top: `${frac(p.page, 0)}%`, height: `${frac(p.page, p.height) - frac(p.page, 0)}%` }} />
      ))}
      <div className="sb-view" style={{ top: `${(layout.viewTop / layout.total) * 100}%`, height: `${(layout.viewH / layout.total) * 100}%` }} />
      {clusters.map((c) => (
        <button
          key={c.id}
          className="sb-mark ink"
          style={{ top: `${frac(c.page, c.bbox.y)}%` }}
          title="Your ink"
          onClick={(e) => { e.stopPropagation(); onNavigate({ page: c.page, y: c.bbox.y, clusterId: c.id }); }}
        />
      ))}
      {highlights
        .filter((h) => showDownRated || h.annotation.rating !== 'down')
        .map(({ annotation: a, color }) => (
          <button
            key={a.id}
            className="sb-mark ai"
            style={{ top: `${frac(a.rects[0].page, a.rects[0].y)}%`, background: color }}
            title={a.quote}
            onClick={(e) => { e.stopPropagation(); onNavigate({ page: a.rects[0].page, y: a.rects[0].y, annotationId: a.id }); }}
          />
        ))}
    </div>
  );
}
