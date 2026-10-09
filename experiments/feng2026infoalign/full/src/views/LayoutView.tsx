// Layout view — process 5: P5.1 [tool_1 evaluate] layout_rankings → P5.2 [tool_2 generate] layout_blueprints → P5.3 [human select].
// Selecting a layout triggers process 6, P6.1 [tool_3 compose].
import { useEffect, useMemo, useState } from 'react';
import type { Store, ViewId } from '../App.tsx';
import type { Blueprint } from '../../shared/types.ts';
import { scoreLayouts } from '../tools/layoutScoring.ts';
import { generateBlueprints } from '../tools/layoutOptimizer.ts';
import { composeInfographic } from '../tools/compose.ts';
import { exportSvg } from '../tools/render.ts';
import { ensureFonts } from '../tools/text.ts';

const LAYOUT_NAMES: Record<string, string> = {
  list: 'List',
  timeline: 'Timeline',
  grid: 'Grid',
  comparison: 'Comparison',
  radial: 'Radial (hub & spokes)',
  flow: 'Flow (zig-zag)',
};

export function LayoutView({ store, go }: { store: Store; go: (v: ViewId) => void }) {
  const { project: p, update } = store;
  const [fontsReady, setFontsReady] = useState(false);
  useEffect(() => {
    setFontsReady(false);
    ensureFonts(p.style ? [p.style.titleFont, p.style.bodyFont] : []).then(() => setFontsReady(true));
  }, [p.style?.titleFont, p.style?.bodyFont]);

  const pieces = p.storyPieces;
  const units = p.storyUnits.filter((u) => u.text.trim());

  // P5.1 tool_1 evaluate (deterministic, recomputed when its inputs change)
  const rankings = useMemo(
    () => scoreLayouts({ pieces, links: p.storyLinks, units, charts: p.charts }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pieces, p.storyLinks, p.storyUnits, p.charts],
  );
  // P5.2 tool_2 generate
  const blueprints = useMemo(
    () =>
      p.style
        ? generateBlueprints({ title: p.storyGoal, pieces, links: p.storyLinks, units, charts: p.charts, highlights: p.highlights, style: p.style, rankings })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rankings, p.style, p.storyGoal, p.highlights, fontsReady],
  );
  useEffect(() => {
    update({ layoutRankings: rankings, layoutBlueprints: blueprints });
  }, [rankings, blueprints, update]);

  const composeFrom = (bp: Blueprint) =>
    composeInfographic({
      blueprint: bp,
      title: p.storyGoal || 'Untitled infographic',
      pieces,
      units,
      highlights: p.highlights,
      charts: p.charts,
      icons: p.icons,
      style: p.style!,
    });

  // P5.3 human select → layout_blueprint_1, then P6.1 tool_3 compose → infographic_1
  const select = (bp: Blueprint) => {
    if (p.infographic && !confirm('Recompose the canvas with this layout? Your canvas edits will be replaced.')) return;
    update({ layoutBlueprint: bp, infographic: composeFrom(bp) });
    go('canvas');
  };

  if (!p.style) return <div className="empty">Create a style first.</div>;

  return (
    <div className="layout-view">
      <p className="hint">
        Six layout types are scored against your story's structure and narrative links. Each is then optimized into a blueprint that places every piece, unit, chart, and icon. Preview them and pick one.
      </p>
      <div className="blueprint-grid">
        {blueprints.map((bp, i) => {
          const r = rankings.find((r) => r.layout === bp.layout)!;
          const svg = exportSvg(composeFrom(bp));
          const selected = p.layoutBlueprint?.layout === bp.layout;
          return (
            <article key={bp.layout} className={`blueprint-card ${selected ? 'selected' : ''}`}>
              <header>
                <span className="rank">#{i + 1}</span>
                <h3>{LAYOUT_NAMES[bp.layout]}</h3>
                <span className="score" title="Blueprint score: 75% rule-based ranking + 25% layout fit">{bp.score}</span>
              </header>
              <div className="bp-preview" onClick={() => select(bp)} dangerouslySetInnerHTML={{ __html: svg.replace(/^<\?xml[^>]*>/, '').replace(/width="\d+" height="\d+"/, 'width="100%" height="100%" preserveAspectRatio="xMidYMin meet"') }} />
              <div className="bar">
                <i style={{ width: `${r.score}%` }} />
              </div>
              <ul className="reasons">
                {r.reasons.map((x) => (
                  <li key={x} className={x.startsWith('-') ? 'neg' : ''}>{x}</li>
                ))}
              </ul>
              <button className={selected ? 'ghost' : 'primary'} onClick={() => select(bp)}>
                {selected ? 'Selected: recompose' : 'Use this layout'}
              </button>
            </article>
          );
        })}
      </div>
    </div>
  );
}
