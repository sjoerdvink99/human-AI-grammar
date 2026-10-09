// interpretive_paths_n*: knowledge-graph paths (up to 3 hops) that explain a
// predicted pair, scored with the trained model's relation weights and the
// similarity of the node embeddings along the path.
import type { InterpretivePath, KG, KGNode } from '../../shared/types.ts';
import type { TrainedModel } from '../gnn/rgcn.ts';
import { SL_RELATION } from './compose.ts';

interface Adj {
  to: string;
  relation: string;
  edgeId: string;
  dir: 1 | -1;
}

export class PathExplainer {
  private adj = new Map<string, Adj[]>();
  private nodeById: Map<string, KGNode>;
  private relW: Map<string, number>;
  private emb = new Map<string, Float64Array>();

  constructor(kg: KG, private model: TrainedModel) {
    this.nodeById = new Map(kg.nodes.map((n) => [n.id, n]));
    for (const n of kg.nodes) this.adj.set(n.id, []);
    for (const e of kg.edges) {
      this.adj.get(e.source)!.push({ to: e.target, relation: e.relation, edgeId: e.id, dir: 1 });
      this.adj.get(e.target)!.push({ to: e.source, relation: e.relation, edgeId: e.id, dir: -1 });
    }
    const maxW = Math.max(...model.relationWeights);
    this.relW = new Map(model.relations.map((r, i) => [r, model.relationWeights[i] / maxW]));
    model.nodeIds.forEach((id, i) => {
      const v = Float64Array.from(model.embeddings.slice(i * model.hidden, (i + 1) * model.hidden));
      const norm = Math.hypot(...v) || 1;
      this.emb.set(id, v.map((x) => x / norm));
    });
  }

  private sim(u: string, v: string) {
    const a = this.emb.get(u)!;
    const b = this.emb.get(v)!;
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  }

  metapathOf(nodes: string[], relations: string[]): string {
    const parts = (ns: string[], rs: string[]) =>
      ns.map((n, i) => (i < rs.length ? `${this.nodeById.get(n)!.type} -${rs[i]}- ` : this.nodeById.get(n)!.type)).join('');
    const fwd = parts(nodes, relations);
    const rev = parts(nodes.slice().reverse(), relations.slice().reverse());
    return fwd <= rev ? fwd : rev;
  }

  explain(a: string, b: string, maxHops = 3, keep = 6): InterpretivePath[] {
    const found: InterpretivePath[] = [];
    const walk = (cur: string, nodes: string[], hops: Adj[]) => {
      if (hops.length > 0 && cur === b) {
        const relations = hops.map((h) => h.relation);
        let logImp = 0;
        for (let i = 0; i < hops.length; i++) {
          const imp = (this.relW.get(hops[i].relation) ?? 0.01) * (0.5 + 0.5 * this.sim(nodes[i], nodes[i + 1]));
          logImp += Math.log(Math.max(imp, 1e-6));
        }
        const score = Math.exp(logImp / hops.length) * 0.85 ** (hops.length - 1);
        found.push({
          a,
          b,
          nodes: nodes.slice(),
          relations,
          edgeIds: hops.map((h) => h.edgeId),
          directions: hops.map((h) => h.dir),
          metapath: this.metapathOf(nodes, relations),
          score,
        });
        return;
      }
      if (hops.length === maxHops) return;
      for (const h of this.adj.get(cur) ?? []) {
        if (nodes.includes(h.to)) continue;
        if (h.to !== b && hops.length === maxHops - 1) continue;
        // the direct SL label between a and b is not an explanation of itself
        if (hops.length === 0 && h.to === b && h.relation === SL_RELATION) continue;
        nodes.push(h.to);
        hops.push(h);
        walk(h.to, nodes, hops);
        nodes.pop();
        hops.pop();
      }
    };
    walk(a, [a], []);
    found.sort((x, y) => y.score - x.score);
    return found.slice(0, keep);
  }
}
