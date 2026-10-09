import type { Rubric, RubricCriterion } from './types';

/**
 * Parse a rubric from JSON or from a plain-text format:
 *
 *   # Rubric title
 *   ## Criterion name | 4
 *   Description line(s)
 *   - 4 Excellent: descriptor
 *   - 2 Developing: descriptor
 */
export function parseRubric(input: string): Rubric {
  const trimmed = input.trim();
  if (trimmed.startsWith('{')) return validateRubric(JSON.parse(trimmed));
  let title = 'Rubric';
  const criteria: RubricCriterion[] = [];
  let cur: RubricCriterion | null = null;
  for (const raw of trimmed.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('## ')) {
      const [name, max] = line.slice(3).split('|').map((s) => s.trim());
      cur = { id: `c${criteria.length + 1}`, name, description: '', maxPoints: Number(max) || 4, levels: [] };
      criteria.push(cur);
    } else if (line.startsWith('# ')) {
      title = line.slice(2).trim();
    } else if (line.startsWith('- ') && cur) {
      const m = line.slice(2).match(/^(\d+(?:\.\d+)?)\s*([^:]*):\s*(.*)$/);
      if (m) {
        cur.levels.push({ id: `${cur.id}l${cur.levels.length + 1}`, points: Number(m[1]), label: m[2].trim() || m[1], descriptor: m[3].trim() });
      } else {
        cur.levels.push({ id: `${cur.id}l${cur.levels.length + 1}`, points: 0, label: '', descriptor: line.slice(2) });
      }
    } else if (cur) {
      cur.description = (cur.description + ' ' + line).trim();
    }
  }
  return validateRubric({ title, criteria });
}

export function validateRubric(r: any): Rubric {
  if (!r || !Array.isArray(r.criteria) || r.criteria.length === 0) throw new Error('Rubric needs at least one criterion');
  return {
    title: String(r.title ?? 'Rubric'),
    criteria: r.criteria.map((c: any, i: number) => {
      const id = String(c.id ?? `c${i + 1}`);
      const levels = (Array.isArray(c.levels) ? c.levels : []).map((l: any, j: number) => ({
        id: String(l.id ?? `${id}l${j + 1}`),
        label: String(l.label ?? ''),
        points: Number(l.points ?? 0),
        descriptor: String(l.descriptor ?? ''),
      }));
      if (!c.name) throw new Error(`Criterion ${i + 1} has no name`);
      return {
        id,
        name: String(c.name),
        description: String(c.description ?? ''),
        maxPoints: Number(c.maxPoints ?? Math.max(4, ...levels.map((l: any) => l.points))),
        levels,
      };
    }),
  };
}
