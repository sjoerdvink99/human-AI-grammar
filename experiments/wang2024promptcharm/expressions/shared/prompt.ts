// Prompt helpers. A prompt is "subject, modifier, modifier, ..." (comma-separated).

/** Split a prompt into trimmed comma-separated segments. */
export function splitSegments(prompt: string): string[] {
  return prompt
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** tool_1 extract (process 4) / tool_2 extract helper: the modifiers of a prompt (all segments after the subject). */
export function splitModifiers(prompt: string): string[] {
  return splitSegments(prompt).slice(1).map(normaliseModifier).filter(Boolean);
}

export function normaliseModifier(m: string): string {
  return m.toLowerCase().replace(/\s+/g, " ").replace(/^[\s.;:]+|[\s.;:]+$/g, "");
}

/** tool_1 modify (process 3): replace one modifier segment in the prompt. */
export function replaceModifier(prompt: string, oldModifier: string, newModifier: string): string {
  const segs = splitSegments(prompt);
  const target = normaliseModifier(oldModifier);
  const idx = segs.findIndex((s, i) => i > 0 && normaliseModifier(s) === target);
  if (idx === -1) return appendModifiers(prompt, [newModifier]);
  segs[idx] = newModifier;
  return segs.join(", ");
}

/** tool_1 modify (process 4): append modifiers that are not yet in the prompt. */
export function appendModifiers(prompt: string, modifiers: string[]): string {
  const segs = splitSegments(prompt);
  const have = new Set(segs.map(normaliseModifier));
  for (const m of modifiers) {
    const n = normaliseModifier(m);
    if (n && !have.has(n)) {
      segs.push(m.trim());
      have.add(n);
    }
  }
  return segs.join(", ");
}
