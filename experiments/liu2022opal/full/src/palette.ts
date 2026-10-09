/** Process 17 (tool_1 compose): selected keywords + tones + keyword icons + tone icons → subject_palette_1*. */
export function composeSubjectPalette(sel: {
  keyword: string[];
  tone: string[];
  keywordIcon: string[];
  toneIcon: string[];
}): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of [...sel.keyword, ...sel.tone, ...sel.keywordIcon, ...sel.toneIcon]) {
    const k = s.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(s);
    }
  }
  return out;
}
