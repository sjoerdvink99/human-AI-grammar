// tool_2: deterministic text realisation (select, generate, compose).
import type { Chain, ConceptGraph, GraphEdge, Paragraph, Relation, Section, Sentence } from "./types";

const TEMPLATES: Record<Relation, string> = {
  "is a": "{A} is a kind of {B}.",
  "part of": "{A} is part of {B}.",
  causes: "{A} causes {B}.",
  "leads to": "{A} leads to {B}.",
  requires: "{A} requires {B}.",
  enables: "{A} enables {B}.",
  "contrasts with": "{A} contrasts with {B}.",
  "example of": "{A} is an example of {B}.",
  "characterized by": "{A} is characterized by {B}.",
  "related to": "{A} is related to {B}.",
};

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// ---------- process 3: [tool_2 generate]  r10 + r12 -> r13 ----------
export function realizeProposition(a: string, rel: Relation, b: string): string {
  return cap(TEMPLATES[rel].replace("{A}", a.trim()).replace("{B}", b.trim()));
}

// ---------- process 5: [tool_2 select]  r5 -> r15* ----------
/** Connected components (undirected) of the map, as arrays of node ids, ordered by size. */
export function components(g: ConceptGraph): string[][] {
  const adj = new Map<string, string[]>(g.nodes.map((n) => [n.id, []]));
  for (const e of g.edges) {
    adj.get(e.source)?.push(e.target);
    adj.get(e.target)?.push(e.source);
  }
  const seen = new Set<string>();
  const comps: string[][] = [];
  for (const n of g.nodes) {
    if (seen.has(n.id)) continue;
    const stack = [n.id];
    const comp: string[] = [];
    seen.add(n.id);
    while (stack.length) {
      const x = stack.pop()!;
      comp.push(x);
      for (const y of adj.get(x) ?? []) if (!seen.has(y)) (seen.add(y), stack.push(y));
    }
    comps.push(comp);
  }
  return comps.sort((a, b) => b.length - a.length);
}

/**
 * Cover every edge of r5 exactly once with directed chains. Chains start at nodes with the
 * highest (out - in) degree, then follow unused outgoing edges greedily.
 */
export function selectChains(g: ConceptGraph): Chain[] {
  const comps = components(g);
  const compOf = new Map<string, number>();
  comps.forEach((c, i) => c.forEach((id) => compOf.set(id, i)));
  const used = new Set<string>();
  const out = (id: string) => g.edges.filter((e) => e.source === id && !used.has(e.id));
  const chains: Chain[] = [];
  const balance = (id: string) =>
    g.edges.filter((e) => e.source === id).length - g.edges.filter((e) => e.target === id).length;

  comps.forEach((comp, ci) => {
    const order = [...comp].sort((a, b) => balance(b) - balance(a));
    for (;;) {
      const start = order.find((id) => out(id).length > 0);
      if (!start) break;
      const chain: GraphEdge[] = [];
      let cur = start;
      for (;;) {
        const next = out(cur)[0];
        if (!next) break;
        used.add(next.id);
        chain.push(next);
        cur = next.target;
      }
      chains.push({ component: ci, edgeIds: chain.map((e) => e.id) });
    }
  });
  return chains;
}

// ---------- process 5: [tool_2 generate]  r15* -> r16* ----------
export function generateSentences(g: ConceptGraph, r15: Chain[]): Sentence[] {
  const label = (id: string) => g.nodes.find((n) => n.id === id)?.label ?? id;
  const out: Sentence[] = [];
  r15.forEach((c, ci) => {
    for (const eid of c.edgeIds) {
      const e = g.edges.find((x) => x.id === eid);
      if (!e) continue;
      const text = e.proposition?.trim() || realizeProposition(label(e.source), e.relation, label(e.target));
      out.push({ chain: ci, edgeId: eid, text });
    }
  });
  return out;
}

// ---------- process 5: [tool_2 compose]  r16* -> r17* ----------
const lower1 = (t: string) => t[0].toLowerCase() + t.slice(1);

/**
 * One paragraph per group of consecutive chains that start from the same concept (same subject).
 * Within a chain, later sentences are joined with "In turn,"; further chains with "Also,"/"Moreover,".
 */
export function composeParagraphs(r15: Chain[], r16: Sentence[], g?: ConceptGraph): Paragraph[] {
  const startOf = (c: Chain) => g?.edges.find((e) => e.id === c.edgeIds[0])?.source ?? String(Math.random());
  const out: Paragraph[] = [];
  let prevStart: string | null = null;
  r15.forEach((c, ci) => {
    const sentences = r16.filter((x) => x.chain === ci).map((x) => x.text);
    if (!sentences.length) return;
    const start = startOf(c);
    const last = out[out.length - 1];
    const joinsPrev = last && last.component === c.component && prevStart === start;
    const chainText = sentences.map((t, i) => (i === 0 ? t : "In turn, " + lower1(t))).join(" ");
    if (joinsPrev) {
      const conn = last.chains.length === 1 ? "Also, " : "Moreover, ";
      last.chains.push(ci);
      last.text += " " + conn + lower1(chainText);
    } else {
      out.push({ chains: [ci], component: c.component, text: chainText });
    }
    prevStart = start;
  });
  return out;
}

// ---------- process 5: [tool_2 compose]  r17* -> r18* ----------
export function composeSections(g: ConceptGraph, r15: Chain[], r17: Paragraph[]): Section[] {
  const comps = components(g);
  const sections: Section[] = [];
  comps.forEach((comp, ci) => {
    const paras = r17.filter((p) => p.component === ci);
    if (!paras.length) return;
    const firstChain = r15.find((c) => c.component === ci);
    const firstEdge = g.edges.find((e) => e.id === firstChain?.edgeIds[0]);
    const headId = firstEdge?.source ?? comp[0];
    const heading = cap(g.nodes.find((n) => n.id === headId)?.label ?? "Section");
    sections.push({ component: ci, heading, text: paras.map((p) => p.text).join("\n\n") });
  });
  return sections;
}

export function sectionsToMarkdown(r18: Section[]): string {
  return r18.map((s) => `## ${s.heading}\n\n${s.text}`).join("\n\n");
}
