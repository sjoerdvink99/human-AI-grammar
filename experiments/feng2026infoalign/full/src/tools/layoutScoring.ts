// tool_1 [evaluate]: rule-based layout scoring. Uses the story structure (pieces, units, charts) and
// the narrative relationships (story_links) to score the six layout types → layout_rankings_1.
import { LAYOUT_TYPES, type ChartSpec, type LayoutRanking, type LayoutType, type StoryLink, type StoryPiece, type StoryUnit } from '../../shared/types.ts';

export interface StoryStructure {
  pieces: StoryPiece[];
  links: StoryLink[];
  units: StoryUnit[];
  charts: ChartSpec[];
}

/** true if the sequence/cause links form a single chain covering most pieces in order */
function chainCoverage(pieces: StoryPiece[], links: StoryLink[], rel: StoryLink['relation'][]) {
  const order = new Map(pieces.map((p, i) => [p.id, i]));
  const forward = links.filter((l) => rel.includes(l.relation) && (order.get(l.to) ?? 0) === (order.get(l.from) ?? 0) + 1);
  return pieces.length > 1 ? forward.length / (pieces.length - 1) : 0;
}

function hub(pieces: StoryPiece[], links: StoryLink[]) {
  const degree = new Map<string, number>(pieces.map((p) => [p.id, 0]));
  for (const l of links) {
    degree.set(l.from, (degree.get(l.from) ?? 0) + 1);
    degree.set(l.to, (degree.get(l.to) ?? 0) + 1);
  }
  let best = pieces[0]?.id ?? '';
  for (const [id, d] of degree) if (d > (degree.get(best) ?? 0)) best = id;
  return { id: best, degree: degree.get(best) ?? 0 };
}

export function scoreLayouts(s: StoryStructure): LayoutRanking[] {
  const n = s.pieces.length;
  const L = Math.max(1, s.links.length);
  const share = (r: StoryLink['relation']) => s.links.filter((l) => l.relation === r).length / L;
  const seq = share('sequence');
  const cause = share('cause');
  const contrast = share('contrast');
  const elab = share('elaboration');
  const par = share('parallel');
  const unitsPerPiece = s.units.length / Math.max(1, n);
  const trendUnits = s.units.filter((u) => u.label === 'trend').length;
  const comparisonUnits = s.units.filter((u) => u.label === 'comparison').length;
  const h = hub(s.pieces, s.links);
  const seqChain = chainCoverage(s.pieces, s.links, ['sequence']);
  const causeChain = chainCoverage(s.pieces, s.links, ['cause', 'sequence']);

  const rules: Record<LayoutType, [number, string][]> = {
    list: [
      [30, 'Works for any story as a baseline'],
      [25 * (elab + par), 'Elaborating or parallel relations read well top-to-bottom'],
      [unitsPerPiece > 2.5 ? 15 : 0, 'Text-heavy pieces fit full-width rows'],
      [n > 6 ? -15 : 0, 'Many pieces make a long list'],
    ],
    timeline: [
      [50 * seq, 'Sequence relations suggest a temporal order'],
      [25 * seqChain, 'Pieces form a chronological chain'],
      [trendUnits > 0 ? 10 : 0, 'Units describe trends over time'],
      [n < 3 ? -20 : 0, 'Too few pieces for a timeline'],
    ],
    grid: [
      [40 * par, 'Parallel relations: pieces are sibling aspects'],
      [s.links.length === 0 ? 25 : 0, 'Independent pieces without narrative links'],
      [n === 4 || n === 6 ? 15 : n === 3 ? 8 : 0, 'Piece count fills a regular grid'],
      [unitsPerPiece > 3 ? -10 : 0, 'Dense pieces crowd grid cells'],
    ],
    comparison: [
      [60 * contrast, 'Contrast relations call for side-by-side comparison'],
      [comparisonUnits > 0 ? 10 : 0, 'Units contain comparisons'],
      [n % 2 === 0 ? 10 : -5, n % 2 === 0 ? 'Pieces split evenly into two sides' : 'Odd piece count splits unevenly'],
      [contrast === 0 ? -25 : 0, 'No contrasting pieces'],
    ],
    radial: [
      [h.degree >= 3 ? 35 : 0, 'One central piece connects to many others'],
      [30 * elab, 'Elaborations radiate from a central idea'],
      [n >= 4 && n <= 7 ? 10 : -15, n >= 4 && n <= 7 ? 'Piece count fits around a hub' : 'Piece count does not suit a radial arrangement'],
    ],
    flow: [
      [50 * cause, 'Cause relations form a process flow'],
      [25 * causeChain, 'Pieces chain from one to the next'],
      [n >= 3 && n <= 6 ? 10 : -10, 'Piece count suits a zig-zag flow'],
    ],
  };

  return LAYOUT_TYPES.map((layout) => {
    const applied = rules[layout].filter(([v]) => Math.abs(v) >= 0.5);
    const score = Math.max(0, Math.min(100, Math.round(applied.reduce((a, [v]) => a + v, 0))));
    return { layout, score, reasons: applied.map(([v, r]) => `${v > 0 ? '+' : ''}${Math.round(v)} ${r}`) };
  }).sort((a, b) => b.score - a.score);
}

export { hub as findHub };
