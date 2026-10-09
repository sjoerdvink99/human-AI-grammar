// Center view: r6 mind map. Hosts processes 2 (expand), 3 (references → attributes), 5 (own images).
import { useMemo, useRef, useState } from 'react';
import { ReactFlow, Background, Controls, Handle, Position, type Node, type Edge, type NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { Attribute, LibraryItem, MindNode } from '../../../shared/types';
import { post, uploadFiles } from '../api';
import { addAttributes, addIdeas, addImages, childrenOf, createRoot, layout, pathTo, removeNode } from '../mindmap';
import { useStore } from '../store';

type MindNodeData = { node: MindNode; selected: boolean };

function MindNodeView({ data }: NodeProps<Node<MindNodeData>>) {
  const n = data.node;
  return (
    <div className={`mn mn-${n.kind} ${data.selected ? 'sel' : ''} ${n.source ? `src-${n.source}` : ''} ${n.attribute ? `asp-${n.attribute.aspect}` : ''}`}>
      <Handle type="target" position={Position.Left} />
      {n.kind === 'image' ? (
        <>
          <img src={n.image} alt={n.text} />
          <span className="mn-cap">{n.source === 'generated' ? '✦ ' : n.source === 'upload' ? '⇪ ' : ''}{n.text}</span>
        </>
      ) : n.kind === 'attribute' ? (
        <span><b>{n.attribute?.aspect}</b> {n.text}</span>
      ) : (
        <span>{n.text}</span>
      )}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { mind: MindNodeView };

export function MindMapView() {
  const { ws, update, run, busy, selected, select } = useStore();
  const [brief, setBrief] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const lastClick = useRef({ id: '', t: 0 });
  const map = ws?.mindMap;

  const { nodes, edges } = useMemo(() => {
    if (!map) return { nodes: [], edges: [] };
    const pos = layout(map);
    const sel = new Set(selected);
    const nodes: Node<MindNodeData>[] = map.nodes.map((n) => ({ id: n.id, type: 'mind', position: pos.get(n.id) ?? { x: 0, y: 0 }, data: { node: n, selected: sel.has(n.id) }, draggable: false }));
    const edges: Edge[] = map.nodes.filter((n) => n.parentId).map((n) => ({ id: `${n.parentId}-${n.id}`, source: n.parentId!, target: n.id, type: 'smoothstep' }));
    return { nodes, edges };
  }, [map, selected]);

  if (!ws || !map) return null;
  const graph = ws.library.conceptGraph;
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const sel = selected.map((id) => byId.get(id)).filter((n): n is MindNode => !!n);
  const selIdeas = sel.filter((n) => n.kind === 'idea' || n.kind === 'brief');
  const selImages = sel.filter((n) => n.kind === 'image');
  const selAttrs = sel.filter((n) => n.kind === 'attribute');
  const rootId = map.nodes.find((n) => n.kind === 'brief')?.id;

  // ------------------------------------------------ P2: tool_2 compose → model_2 translate → tool_1 match → model_3 expand → tool_2 compose
  const expand = async (nodeId: string, mapNow = useStore.getState().ws!.mindMap) => {
    if (!graph) return;
    const node = mapNow.nodes.find((n) => n.id === nodeId)!; // r7
    const labels = graph.keywords.map((k) => k.label);
    const t = await run('model_2 translate', `Placing “${node.text}” in concept space…`, () => post<{ vector: number[] }>('/api/p2/translate', { text: node.text, concepts: labels }));
    if (!t) return; // r8
    const m = await run('tool_1 match', 'Matching library concepts…', () => post<{ concepts: string[] }>('/api/p2/match', { graph, vector: t.vector }));
    if (!m) return; // r9
    const siblings = childrenOf(mapNow, nodeId).map((c) => c.text);
    const e = await run('model_3 expand', `Expanding with ${m.concepts.join(', ') || 'no matched concepts'}…`, () =>
      post<{ ideas: string[] }>('/api/p2/expand', { selected: node.text, path: pathTo(mapNow, nodeId).map((n) => n.text), concepts: m.concepts, siblings }),
    );
    if (!e) return; // r10
    update((w) => ({ ...w, mindMap: addIdeas(w.mindMap, nodeId, e.ideas, m.concepts) })); // r6_2
  };

  const start = async () => {
    const text = brief.trim();
    if (!text) return;
    const { map: m, rootId } = createRoot(text); // tool_2 compose → r6_1 + r7_1
    update((w) => ({ ...w, brief: text, mindMap: m }));
    select([rootId]);
    await expand(rootId, m);
  };

  // ------------------------------------------------ P3: human select (r11) → tool_1 match → tool_2 compose (r6_3)
  const findReferences = async () => {
    const onMap = map.nodes.filter((n) => n.libraryItemId).map((n) => n.libraryItemId!);
    const r = await run('tool_1 match', 'Retrieving reference images…', () => post<{ items: LibraryItem[] }>('/api/p3/match-images', { graph, items: ws.library.items, nodes: selIdeas, exclude: onMap }));
    if (!r) return;
    if (!r.items.length) return useStore.setState({ error: 'tool_1 match: no library images match the selected ideas' });
    update((w) => ({ ...w, mindMap: addImages(w.mindMap, selIdeas[0].id, r.items.map((it) => ({ url: it.image, caption: it.title, source: 'library', libraryItemId: it.id }))) }));
  };

  // ------------------------------------------------ P3 / P5: human select (r13 / r22) → model_4 extract → tool_2 compose (r6_4 / r6_7)
  const extract = async () => {
    const imgs = selImages;
    const r = await run('model_4 extract', `Extracting design attributes from ${imgs.length} image(s)…`, () => post<{ attributes: Attribute[][] }>('/api/attributes', { images: imgs.map((n) => n.image) }));
    if (!r) return;
    update((w) => {
      let m = w.mindMap;
      imgs.forEach((n, i) => (m = addAttributes(m, n.id, r.attributes[i] ?? [])));
      return { ...w, mindMap: m };
    });
    select([]);
  };

  // ------------------------------------------------ P3 human select (r15) → recipe (human modify → r16); P5 human select (r24)
  const addToRecipe = () => {
    update((w) => {
      const have = new Set(w.recipe.map((a) => `${a.aspect}|${a.value}`));
      const add = selAttrs.map((n) => n.attribute!).filter((a) => !have.has(`${a.aspect}|${a.value}`));
      return { ...w, recipe: [...w.recipe, ...add] };
    });
    select([]);
  };

  // ------------------------------------------------ P5: r21 own images → tool_2 compose (r6_6)
  const onUpload = async (files: FileList | null) => {
    if (!files?.length) return;
    const parent = selIdeas[0]?.id ?? rootId;
    if (!parent) return;
    const urls = await run('tool_2 compose', 'Adding your images to the map…', () => uploadFiles(files));
    if (urls) update((w) => ({ ...w, mindMap: addImages(w.mindMap, parent, urls.map((u, i) => ({ url: u, caption: files[i]?.name ?? 'my image', source: 'upload' }))) }));
  };

  const onNodeClick = (e: React.MouseEvent, n: Node) => {
    const multi = e.shiftKey || e.metaKey || e.ctrlKey;
    // Double-click on an idea = select it and expand (P2 loop). Detected here because the
    // selection re-render on the first click swallows the native dblclick event.
    const now = Date.now();
    const isDouble = lastClick.current.id === n.id && now - lastClick.current.t < 400;
    lastClick.current = { id: n.id, t: now };
    const kind = byId.get(n.id)?.kind;
    if (isDouble && !multi && (kind === 'idea' || kind === 'brief') && !busy) {
      select([n.id]);
      expand(n.id);
      return;
    }
    if (!multi) return select([n.id]);
    const clicked = byId.get(n.id);
    // Multi-selection stays within one kind (ideas, images, or attributes).
    const sameKind = selected.filter((id) => {
      const k = byId.get(id)?.kind;
      const group = (x?: string) => (x === 'brief' ? 'idea' : x);
      return group(k) === group(clicked?.kind);
    });
    select(sameKind.includes(n.id) ? sameKind.filter((id) => id !== n.id) : [...sameKind, n.id]);
  };

  if (!graph)
    return (
      <div className="empty">
        <p>Build the concept graph in the <b>Library</b> tab first.</p>
        <button onClick={() => useStore.getState().setTab('library')}>Go to Library</button>
      </div>
    );

  if (!map.nodes.length)
    return (
      <div className="empty brief">
        <h2>What are you designing?</h2>
        <p className="muted">Write a design brief. It becomes the root of your mind map.</p>
        <textarea rows={3} value={brief} placeholder="e.g. A poster for a small autumn music festival by the lake" onChange={(e) => setBrief(e.target.value)} />
        <button className="primary" disabled={!brief.trim() || !!busy} onClick={start}>Start mind map</button>
      </div>
    );

  return (
    <div className="mapview">
      <div className="flow">
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodeClick={onNodeClick} onPaneClick={() => select([])} fitView minZoom={0.15} zoomOnDoubleClick={false} nodesConnectable={false} proOptions={{ hideAttribution: true }}>
          <Background gap={24} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <div className="selbar">
        {sel.length === 0 && <span className="muted">Click a node to select it; shift-click to select several of the same kind. Double-click an idea to expand it.</span>}
        {selIdeas.length > 0 && (
          <>
            <span>{selIdeas.length} idea(s) selected</span>
            <button className="primary" disabled={!!busy || selIdeas.length !== 1} onClick={() => expand(selIdeas[0].id)} title="model_2 translate → tool_1 match → model_3 expand">Expand ideas</button>
            <button disabled={!!busy} onClick={findReferences} title="tool_1 match against the concept graph">Find reference images</button>
          </>
        )}
        {selImages.length > 0 && (
          <>
            <span>{selImages.length} image(s) selected</span>
            <button className="primary" disabled={!!busy} onClick={extract} title="model_4 extract">Extract attributes</button>
          </>
        )}
        {selAttrs.length > 0 && (
          <>
            <span>{selAttrs.length} attribute(s) selected</span>
            <button className="primary" onClick={addToRecipe}>Add to recipe</button>
          </>
        )}
        {sel.length === 1 && sel[0].kind !== 'brief' && (
          <button className="ghost" onClick={() => { update((w) => ({ ...w, mindMap: removeNode(w.mindMap, sel[0].id) })); select([]); }}>Remove</button>
        )}
        <span className="spacer" />
        <button disabled={!!busy} onClick={() => fileRef.current?.click()} title="Add your own images under the selected idea (or the brief)">Add my images…</button>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { onUpload(e.target.files); e.target.value = ''; }} />
        <span className="muted small">map v{map.version}</span>
      </div>
    </div>
  );
}
