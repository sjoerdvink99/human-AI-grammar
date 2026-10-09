// tool_2 decompose — open information extraction with a shallow constituency parse.
// (insight) + (entities) -> (propositions)*
// Uses compromise for part-of-speech tagging and clause splitting; each clause yields a
// (subject; relation; object) triple from its noun phrase / verb phrase / remainder.
import nlp from 'compromise';
import type { Entities, Proposition } from '../../shared/types.ts';

export function decomposeInsight(insight: string, entities: Entities): Proposition[] {
  const doc = nlp(insight);
  const out: Proposition[] = [];
  let lastSubject = '';
  const entityNames = [...entities.players.map((p) => p.mention), ...entities.teams.map((t) => t.mention)];
  for (const sentence of doc.sentences().json() as { text: string }[]) {
    const clauses = (nlp(sentence.text).clauses().out('array') as string[])
      .flatMap((c) => c.split(/\b(?:while|whereas|but|and then|after|before|as)\b/i))
      .map((c) => c.trim().replace(/^[,;\s]+|[,;.\s]+$/g, ''))
      .filter((c) => c.split(/\s+/).length >= 2);
    for (const clause of clauses) {
      const c = nlp(clause);
      const verbs = c.verbs();
      if (!verbs.found) continue;
      const vText = (verbs.eq(0).out('text') as string).trim();
      const idx = clause.toLowerCase().indexOf(vText.toLowerCase());
      let subject = idx > 0 ? clause.slice(0, idx).trim() : '';
      const object = idx >= 0 ? clause.slice(idx + vText.length).trim() : '';
      // prefer the named entity inside the subject phrase; resolve dropped subjects to the previous one
      const ent = entityNames.find((n) => subject.toLowerCase().includes(n.toLowerCase()));
      if (ent) subject = ent;
      if (!subject) subject = lastSubject || (nlp(clause).nouns().eq(0).out('text') as string);
      if (!subject) continue;
      lastSubject = subject;
      const relation = ((verbs.eq(0) as any).toInfinitive().out('text') as string) || vText;
      out.push({ subject, relation, object: object || '—', clause });
    }
  }
  return out;
}
