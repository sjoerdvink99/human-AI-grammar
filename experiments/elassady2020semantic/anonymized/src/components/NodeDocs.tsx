import { clusterOf } from '../lib/cluster';
import { clusterColor, conceptColor } from '../lib/colors';
import { highlightConcepts } from '../lib/text';
import { docsAtNode, pathRule } from '../lib/tree';
import type { ClusterTree, Concept, DTNode, Doc } from '../lib/types';

interface Props {
  root: DTNode; // r10
  nodeId: string; // r13
  tree: ClusterTree;
  docById: Map<string, Doc>;
  concepts: Concept[];
  selectedDoc: string | null; // r15
  onSelectDoc: (id: string) => void; // [human select]
}

/** P2: documents reaching the selected node (r14), the chosen one (r15), and its concept passages (r16). */
export function NodeDocs({ root, nodeId, tree, docById, concepts, selectedDoc, onSelectDoc }: Props) {
  const r14 = docsAtNode(root, nodeId); // [tool_4 select]
  const rule = pathRule(root, nodeId);
  const of = clusterOf(tree);
  const doc = selectedDoc ? docById.get(selectedDoc) : undefined;
  const r16 = doc ? highlightConcepts(doc.text, concepts) : []; // [tool_4 extract]

  return (
    <div className="panel nodedocs">
      <div className="panel-head">
        <h2>Documents at node <small>{r14.length}</small></h2>
      </div>
      <p className="rule small">{rule.length ? rule.join(' ∧ ') : 'all documents (root)'}</p>
      <ul className="doclist">
        {r14.map((id) => {
          const d = docById.get(id)!;
          return (
            <li key={id} className={id === selectedDoc ? 'sel' : ''} onClick={() => onSelectDoc(id)}>
              <span className="swatch" style={{ background: clusterColor(of.get(id) ?? -1) }} />
              <span className="small">{d.text}</span>
            </li>
          );
        })}
      </ul>
      {doc && (
        <div className="docview">
          <h3>{doc.id} <small className="muted">{Object.entries(doc.attrs).map(([k, v]) => `${k} ${v}`).join(' · ')}</small></h3>
          <p>{renderHighlighted(doc.text, r16, concepts)}</p>
          <ul className="passages small">
            {r16.length === 0 && <li className="muted">No concept keywords in this document.</li>}
            {r16.map((h, i) => {
              const ci = concepts.findIndex((c) => c.id === h.conceptId);
              return (
                <li key={i}>
                  <mark style={{ background: conceptColor(ci) }}>{doc.text.slice(h.start, h.end)}</mark> → {concepts[ci]?.name}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

function renderHighlighted(text: string, hs: { start: number; end: number; conceptId: string }[], concepts: Concept[]) {
  const out: React.ReactNode[] = [];
  let pos = 0;
  hs.forEach((h, i) => {
    if (h.start > pos) out.push(text.slice(pos, h.start));
    const ci = concepts.findIndex((c) => c.id === h.conceptId);
    out.push(
      <mark key={i} style={{ background: conceptColor(ci) }} title={concepts[ci]?.name}>
        {text.slice(h.start, h.end)}
      </mark>,
    );
    pos = h.end;
  });
  out.push(text.slice(pos));
  return out;
}
