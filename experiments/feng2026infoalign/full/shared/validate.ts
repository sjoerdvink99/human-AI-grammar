// Validation of generative outputs. The design's representation constraints are enforced here, not only in prompts.
import {
  CHART_TYPES,
  FONTS,
  INSIGHT_LABELS,
  LINK_RELATIONS,
  type ChartSpec,
  type FontName,
  type Highlight,
  type IconKeyword,
  type InsightLabel,
  type LinkRelation,
  type Palette,
  type StoryLink,
  type StoryPiece,
  type StoryUnit,
  type Style,
} from './types.ts';

const str = (v: unknown, max = 2000): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function validatePieces(raw: { pieces?: unknown; links?: unknown }): { pieces: StoryPiece[]; links: StoryLink[] } {
  const pieces: StoryPiece[] = [];
  const idMap = new Map<string, string>();
  for (const p of Array.isArray(raw.pieces) ? raw.pieces : []) {
    const title = str(p?.title, 120);
    if (!title) continue;
    const id = `p${pieces.length + 1}`;
    idMap.set(str(p?.id) || id, id);
    pieces.push({ id, title, summary: str(p?.summary, 600) });
    if (pieces.length >= 8) break;
  }
  if (pieces.length === 0) throw new Error('The model returned no story pieces.');
  const links: StoryLink[] = [];
  const seen = new Set<string>();
  for (const l of Array.isArray(raw.links) ? raw.links : []) {
    const from = idMap.get(str(l?.from));
    const to = idMap.get(str(l?.to));
    const relation = str(l?.relation) as LinkRelation;
    if (!from || !to || from === to || !LINK_RELATIONS.includes(relation)) continue;
    const key = `${from}>${to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ from, to, relation });
  }
  return { pieces, links };
}

export function validateUnits(raw: { units?: unknown }, pieces: StoryPiece[]): StoryUnit[] {
  const pieceIds = new Set(pieces.map((p) => p.id));
  const units: StoryUnit[] = [];
  const perPiece = new Map<string, number>();
  for (const u of Array.isArray(raw.units) ? raw.units : []) {
    const pieceId = str(u?.pieceId);
    const text = str(u?.text, 300);
    if (!pieceIds.has(pieceId) || !text) continue;
    const n = (perPiece.get(pieceId) ?? 0) + 1;
    if (n > 5) continue;
    perPiece.set(pieceId, n);
    const label = (INSIGHT_LABELS as readonly string[]).includes(str(u?.label))
      ? (str(u?.label) as InsightLabel)
      : 'qualitative';
    units.push({ id: `${pieceId}u${n}`, pieceId, text, label });
  }
  if (units.length === 0) throw new Error('The model returned no story units.');
  return units;
}

/** highlights must be exact (case-preserving) substrings of the unit text they refer to. */
export function validateHighlights(raw: { highlights?: unknown }, units: StoryUnit[]): Highlight[] {
  const byId = new Map(units.map((u) => [u.id, u]));
  const out: Highlight[] = [];
  for (const h of Array.isArray(raw.highlights) ? raw.highlights : []) {
    const unit = byId.get(str(h?.unitId));
    const phrase = str(h?.phrase, 120);
    if (!unit || !phrase) continue;
    const idx = unit.text.toLowerCase().indexOf(phrase.toLowerCase());
    if (idx < 0) continue;
    const exact = unit.text.slice(idx, idx + phrase.length);
    if (out.some((o) => o.unitId === unit.id && o.phrase === exact)) continue;
    if (out.filter((o) => o.unitId === unit.id).length >= 2) continue;
    out.push({ unitId: unit.id, phrase: exact });
  }
  return out;
}

export function validateIconKeywords(raw: { keywords?: unknown }, pieces: StoryPiece[]): IconKeyword[] {
  const got = new Map<string, string>();
  for (const k of Array.isArray(raw.keywords) ? raw.keywords : []) {
    const kw = str(k?.keyword, 40).toLowerCase();
    if (kw && pieces.some((p) => p.id === str(k?.pieceId))) got.set(str(k?.pieceId), kw);
  }
  // every piece gets a keyword; fall back to the first word of its title
  return pieces.map((p) => ({
    pieceId: p.id,
    keyword: got.get(p.id) ?? (p.title.split(/\s+/)[0] || 'idea').toLowerCase(),
  }));
}

export const hasNumber = (text: string) => /\d/.test(text);

/** charts: only for units with numbers; values must be finite and should appear in the unit text. */
export function validateCharts(raw: { charts?: unknown }, units: StoryUnit[]): ChartSpec[] {
  const byId = new Map(units.map((u) => [u.id, u]));
  const out: ChartSpec[] = [];
  for (const c of Array.isArray(raw.charts) ? raw.charts : []) {
    const unit = byId.get(str(c?.unitId));
    if (!unit || !hasNumber(unit.text) || out.some((o) => o.unitId === unit.id)) continue;
    const type = (CHART_TYPES as readonly string[]).includes(str(c?.type)) ? (str(c?.type) as ChartSpec['type']) : 'bar';
    const data = (Array.isArray(c?.data) ? c.data : [])
      .map((d: { label?: unknown; value?: unknown }) => ({ label: str(d?.label, 40), value: Number(d?.value) }))
      .filter((d: { value: number }) => Number.isFinite(d.value))
      .slice(0, 12);
    if (data.length === 0) continue;
    // grounding: at least one value must appear in the unit's text
    const textNums = (unit.text.replace(/,/g, '').match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    const grounded = data.some((d: { value: number }) =>
      textNums.some((n) => Math.abs(n - d.value) < 1e-6 || Math.abs(n * 1000 - d.value) < 1e-6 || Math.abs(n * 1e6 - d.value) < 1e-6 || Math.abs(n * 1e9 - d.value) < 1e-6),
    );
    if (!grounded) continue;
    const fixedType = data.length === 1 && type !== 'pie' && type !== 'donut' ? 'number' : type;
    out.push({ unitId: unit.id, type: fixedType, title: str(c?.title, 80), unit: str(c?.unit, 20), data });
  }
  return out;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const hex = (v: unknown, fallback: string) => {
  const s = str(v);
  if (HEX.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) return ('#' + [...s.slice(1)].map((c) => c + c).join('')).toLowerCase();
  return fallback;
};
const font = (v: unknown, fallback: FontName): FontName =>
  (FONTS as readonly string[]).includes(str(v)) ? (str(v) as FontName) : fallback;

export const DEFAULT_PALETTE: Palette = {
  background: '#fbf8f3',
  primary: '#1f4e79',
  secondary: '#5b8fb9',
  accent: '#e07a3f',
  text: '#1d1d1f',
  muted: '#7a7f87',
};

export function validateStyle(raw: Partial<Record<string, unknown>>): Style {
  const p = (raw.palette ?? {}) as Record<string, unknown>;
  return {
    palette: {
      background: hex(p.background, DEFAULT_PALETTE.background),
      primary: hex(p.primary, DEFAULT_PALETTE.primary),
      secondary: hex(p.secondary, DEFAULT_PALETTE.secondary),
      accent: hex(p.accent, DEFAULT_PALETTE.accent),
      text: hex(p.text, DEFAULT_PALETTE.text),
      muted: hex(p.muted, DEFAULT_PALETTE.muted),
    },
    titleFont: font(raw.titleFont, 'Montserrat'),
    bodyFont: font(raw.bodyFont, 'Inter'),
    tone: str(raw.tone, 80),
    rationale: str(raw.rationale, 500),
  };
}

/** icons: keep only safe, self-contained SVG markup. */
export function sanitizeSvg(svg: string): string | null {
  let s = String(svg ?? '').trim();
  const start = s.indexOf('<svg');
  const end = s.lastIndexOf('</svg>');
  if (start < 0 || end < 0) return null;
  s = s.slice(start, end + 6);
  s = s
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<(image|use|a|iframe|style)\b[\s\S]*?(\/>|<\/\1>)/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\s(xlink:)?href\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/javascript:/gi, '');
  if (!/viewBox=/i.test(s)) s = s.replace('<svg', '<svg viewBox="0 0 64 64"');
  if (!/xmlns=/i.test(s)) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  // drop fixed width/height on root so it scales into its box
  s = s.replace(/^<svg([^>]*)>/, (_m, attrs: string) => `<svg${attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/g, '')}>`);
  if (s.length > 20000) return null;
  return s;
}
