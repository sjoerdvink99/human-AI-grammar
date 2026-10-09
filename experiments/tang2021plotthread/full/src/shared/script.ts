import type { StoryScript } from './types.ts';

/**
 * Parse a formatted story script (story_script_1). Accepts either
 *  - JSON: { title, characters: [{id,name}] | string[], scenes: [{time, location?, characters: string[]}] }
 *  - text: optional "title: ..." line, then one scene per line "time | location | Name, Name, ..."
 *    (lines starting with # are comments).
 */
export function parseStoryScript(source: string): StoryScript {
  const trimmed = source.trim();
  if (!trimmed) throw new Error('The script is empty.');
  if (trimmed.startsWith('{')) {
    let raw: unknown;
    try {
      raw = JSON.parse(trimmed);
    } catch (e) {
      throw new Error(`Invalid JSON: ${(e as Error).message}`);
    }
    return normalizeScript(raw);
  }
  return parseTextScript(trimmed);
}

function slug(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'c';
}

function parseTextScript(text: string): StoryScript {
  let title = 'Untitled story';
  const scenes: { time: number; location?: string; characters: string[] }[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const l = line.trim();
    if (!l || l.startsWith('#')) return;
    const m = /^title\s*:\s*(.+)$/i.exec(l);
    if (m) {
      title = m[1].trim();
      return;
    }
    const parts = l.split('|').map((p) => p.trim());
    if (parts.length < 2) throw new Error(`Line ${i + 1}: expected "time | location | names" or "time | names".`);
    const time = Number(parts[0]);
    if (!Number.isFinite(time)) throw new Error(`Line ${i + 1}: time "${parts[0]}" is not a number.`);
    const names = parts[parts.length - 1].split(',').map((n) => n.trim()).filter(Boolean);
    const location = parts.length >= 3 ? parts[1] : undefined;
    scenes.push({ time, location, characters: names });
  });
  return normalizeScript({ title, scenes });
}

/** Validate and normalize any script-shaped object. Character references may be ids or names. */
export function normalizeScript(raw: unknown): StoryScript {
  if (!raw || typeof raw !== 'object') throw new Error('Script must be an object.');
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.scenes) || r.scenes.length === 0) throw new Error('Script needs a non-empty "scenes" array.');
  const byKey = new Map<string, { id: string; name: string }>();
  const characters: { id: string; name: string }[] = [];
  const addChar = (id: string, name: string) => {
    if (byKey.has(id) || byKey.has(name.toLowerCase())) return byKey.get(id) ?? byKey.get(name.toLowerCase())!;
    let uid = id;
    let k = 2;
    while (characters.some((c) => c.id === uid)) uid = `${id}_${k++}`;
    const c = { id: uid, name };
    characters.push(c);
    byKey.set(uid, c);
    byKey.set(name.toLowerCase(), c);
    return c;
  };
  if (Array.isArray(r.characters)) {
    for (const c of r.characters) {
      if (typeof c === 'string') addChar(slug(c), c);
      else if (c && typeof c === 'object') {
        const o = c as Record<string, unknown>;
        const name = String(o.name ?? o.id ?? '');
        if (!name) throw new Error('Every character needs a name or id.');
        addChar(String(o.id ?? slug(name)), name);
      }
    }
  }
  const scenes = (r.scenes as unknown[]).map((s, i) => {
    if (!s || typeof s !== 'object') throw new Error(`Scene ${i + 1} is not an object.`);
    const o = s as Record<string, unknown>;
    const time = Number(o.time ?? o.t ?? i);
    if (!Number.isFinite(time)) throw new Error(`Scene ${i + 1} has an invalid time.`);
    if (!Array.isArray(o.characters) || o.characters.length === 0)
      throw new Error(`Scene ${i + 1} needs a non-empty "characters" list.`);
    const ids = (o.characters as unknown[]).map((ref) => {
      const key = String(ref);
      const found = byKey.get(key) ?? byKey.get(key.toLowerCase());
      return (found ?? addChar(slug(key), key)).id;
    });
    return {
      id: String(o.id ?? `s${i + 1}`),
      time,
      location: o.location != null ? String(o.location) : undefined,
      characters: [...new Set(ids)],
    };
  });
  // a character can only be in one scene per time step
  const seen = new Map<string, string>();
  for (const s of scenes) {
    for (const c of s.characters) {
      const key = `${s.time}:${c}`;
      if (seen.has(key)) throw new Error(`Character "${c}" appears in two scenes at time ${s.time} (${seen.get(key)} and ${s.id}).`);
      seen.set(key, s.id);
    }
  }
  const used = new Set(scenes.flatMap((s) => s.characters));
  return {
    title: String(r.title ?? 'Untitled story'),
    characters: characters.filter((c) => used.has(c.id)),
    scenes,
  };
}

/** Sorted distinct time values; layout time index i corresponds to times[i]. */
export function timeSteps(script: StoryScript): number[] {
  return [...new Set(script.scenes.map((s) => s.time))].sort((a, b) => a - b);
}
