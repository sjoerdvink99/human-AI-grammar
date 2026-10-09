import {
  CHART_TYPES,
  FONT_CHOICES,
  ICON_STYLES,
  INSIGHT_TYPES,
  type ChartSpec,
  type Highlight,
  type Icon,
  type IconKeyword,
  type InsightLabel,
  type InsightType,
  type Style,
  type StoryLinks,
  type StoryPiece,
  type StoryUnit,
} from '../shared/types.ts';

// Validators enforce the representation constraints where each representation is produced.

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, field: string): string => {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`missing string field "${field}"`);
  return v.trim();
};
const arr = (v: unknown, field: string): unknown[] => {
  if (!Array.isArray(v)) throw new Error(`"${field}" must be an array`);
  return v;
};

export function validateStory(raw: unknown): { story_pieces: StoryPiece[]; story_links: StoryLinks } {
  if (!isObj(raw)) throw new Error('expected object');
  const pieces = arr(raw.story_pieces, 'story_pieces').map((p, i) => {
    if (!isObj(p)) throw new Error('piece must be object');
    return { id: `p${i + 1}`, title: str(p.title, 'title'), text: str(p.text, 'text'), _orig: String(p.id ?? '') };
  });
  if (pieces.length < 1) throw new Error('need at least one story piece');
  const idMap = new Map(pieces.map((p) => [p._orig, p.id]));
  const edges = arr(raw.story_links ?? [], 'story_links')
    .filter(isObj)
    .map((e) => ({
      from: idMap.get(String(e.from)) ?? '',
      to: idMap.get(String(e.to)) ?? '',
      relation: typeof e.relation === 'string' ? e.relation.trim() : 'then',
    }))
    .filter((e) => e.from && e.to && e.from !== e.to);
  return { story_pieces: pieces.map(({ _orig, ...p }) => p), story_links: { edges } };
}

export function validateUnits(
  raw: unknown,
  pieces: StoryPiece[],
): { story_units: StoryUnit[]; insight_labels: InsightLabel[] } {
  if (!isObj(raw)) throw new Error('expected object');
  const pieceIds = new Set(pieces.map((p) => p.id));
  const units: StoryUnit[] = [];
  const labels: InsightLabel[] = [];
  for (const u of arr(raw.story_units, 'story_units')) {
    if (!isObj(u)) continue;
    const pieceId = String(u.pieceId ?? '');
    if (!pieceIds.has(pieceId)) continue;
    const label = String(u.insight_label ?? '').toLowerCase() as InsightType;
    const id = `u${units.length + 1}`;
    units.push({ id, pieceId, text: str(u.text, 'text') });
    labels.push({ unitId: id, label: (INSIGHT_TYPES as readonly string[]).includes(label) ? label : 'other' });
  }
  if (units.length < 1) throw new Error('need at least one story unit referencing a valid pieceId');
  return { story_units: units, insight_labels: labels };
}

export function validateHighlights(raw: unknown, units: StoryUnit[]): Highlight[] {
  if (!isObj(raw)) throw new Error('expected object');
  const byId = new Map(units.map((u) => [u.id, u]));
  const out: Highlight[] = [];
  for (const h of arr(raw.highlights, 'highlights')) {
    if (!isObj(h)) continue;
    const unit = byId.get(String(h.unitId));
    if (!unit || typeof h.text !== 'string') continue;
    // A highlight is a selection: it must be a span of the unit's text.
    const idx = unit.text.toLowerCase().indexOf(h.text.trim().toLowerCase());
    if (idx < 0 || !h.text.trim()) continue;
    if (h.text.trim().split(/\s+/).length > 6) continue; // highlights are short spans
    if (out.some((o) => o.unitId === unit.id)) continue;
    out.push({ unitId: unit.id, text: unit.text.slice(idx, idx + h.text.trim().length) });
  }
  return out;
}

export function validateIconKeywords(raw: unknown, units: StoryUnit[]): IconKeyword[] {
  if (!isObj(raw)) throw new Error('expected object');
  const ids = new Set(units.map((u) => u.id));
  const out: IconKeyword[] = [];
  for (const k of arr(raw.icon_keywords, 'icon_keywords')) {
    if (!isObj(k) || !ids.has(String(k.unitId))) continue;
    const kw = String(k.keyword ?? '').trim().split(/\s+/).slice(0, 3).join(' ');
    if (kw && !out.some((o) => o.unitId === k.unitId)) out.push({ unitId: String(k.unitId), keyword: kw.toLowerCase() });
  }
  return out;
}

export function validateCharts(raw: unknown, units: StoryUnit[]): ChartSpec[] {
  if (!isObj(raw)) throw new Error('expected object');
  const ids = new Set(units.map((u) => u.id));
  const out: ChartSpec[] = [];
  for (const c of arr(raw.charts, 'charts')) {
    if (!isObj(c) || !ids.has(String(c.unitId))) continue;
    const type = String(c.type) as ChartSpec['type'];
    if (!(CHART_TYPES as readonly string[]).includes(type)) continue;
    const data = arr(c.data ?? [], 'data')
      .filter(isObj)
      .map((d) => ({ label: String(d.label ?? ''), value: Number(d.value) }))
      .filter((d) => Number.isFinite(d.value));
    if (data.length === 0) continue;
    if ((type === 'pie' || type === 'bar' || type === 'line') && data.length < 2) continue;
    if (data.some((d) => d.value < 0) && type === 'pie') continue;
    out.push({
      unitId: String(c.unitId),
      type,
      title: typeof c.title === 'string' ? c.title : '',
      data: data.slice(0, 12),
      valueSuffix: typeof c.valueSuffix === 'string' ? c.valueSuffix.slice(0, 6) : '',
    });
  }
  return out;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
export function validateStyle(raw: unknown): Style {
  if (!isObj(raw)) throw new Error('expected object');
  const palette = arr(raw.palette, 'palette').map(String);
  if (palette.length < 5 || !palette.slice(0, 5).every((c) => HEX.test(c))) throw new Error('palette must be 5 #rrggbb colours');
  const background = String(raw.background);
  const textColor = String(raw.textColor);
  if (!HEX.test(background) || !HEX.test(textColor)) throw new Error('background/textColor must be #rrggbb');
  const pickFont = (v: unknown) => {
    const i = Number(v);
    return FONT_CHOICES[Number.isInteger(i) && i >= 0 && i < FONT_CHOICES.length ? i : 0];
  };
  const iconStyle = (ICON_STYLES as readonly string[]).includes(String(raw.iconStyle))
    ? (String(raw.iconStyle) as Style['iconStyle'])
    : 'flat';
  return {
    name: str(raw.name, 'name'),
    title: str(raw.title, 'title'),
    palette: palette.slice(0, 5),
    background,
    textColor,
    fontFamily: pickFont(raw.bodyFontIndex),
    titleFont: pickFont(raw.titleFontIndex),
    iconStyle,
    cornerRadius: Math.max(0, Math.min(24, Math.round(Number(raw.cornerRadius) || 8))),
  };
}

/** Remove anything executable or external from model-drawn SVG. */
export function sanitizeSvg(svg: string): string {
  let s = svg.replace(/<\?xml[^>]*>/g, '');
  const inner = s.match(/<svg[^>]*>([\s\S]*)<\/svg>/i);
  if (inner) s = inner[1];
  s = s
    .replace(/<(script|foreignObject|style|image|iframe|a)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|foreignObject|image|iframe)\b[^>]*\/?>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\s(xlink:)?href\s*=\s*("[^"]*"|'[^']*')/gi, '');
  // Drop comments and any tag that is not a basic shape.
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<\s*\/?\s*(?!(?:g|path|circle|ellipse|rect|line|polyline|polygon)\b)[\w:-]+[^>]*>/gi, '');
  return s.trim();
}

export function validateIcons(raw: unknown, keywords: IconKeyword[]): Icon[] {
  if (!isObj(raw)) throw new Error('expected object');
  const byUnit = new Map(keywords.map((k) => [k.unitId, k]));
  const out: Icon[] = [];
  for (const i of arr(raw.icons, 'icons')) {
    if (!isObj(i)) continue;
    const kw = byUnit.get(String(i.unitId));
    if (!kw || typeof i.svg !== 'string') continue;
    const svg = sanitizeSvg(i.svg);
    if (!svg || !/<(path|circle|rect|ellipse|polygon|polyline|line)/i.test(svg)) continue;
    out.push({ unitId: kw.unitId, keyword: kw.keyword, svg });
  }
  if (out.length === 0) throw new Error('no valid icons');
  return out;
}
