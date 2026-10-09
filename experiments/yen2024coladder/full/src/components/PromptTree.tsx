// The hierarchical prompt tree (prompt_tree): [human decompose] / [human modify].
import { useStore } from '../store.ts';
import { BlockEditor } from './BlockEditor.tsx';
import { flatten } from '../tool1/tree.ts';
import { blockRevisions } from '../tool1/history.ts';

function BlockView({ id, index, depth }: { id: string; index: number; depth: number }) {
  const block = useStore((s) => s.tree.blocks[id]);
  const active = useStore((s) => s.activeBlockId === id);
  const seg = useStore((s) => s.code.segments[id] ?? '');
  const busyHere = useStore((s) => s.busyBlockId === id);
  const busy = useStore((s) => !!s.busy);
  const revCount = useStore((s) => blockRevisions(s.snapshots, id).length);
  const isRec = useStore((s) => s.recommendations?.afterId === id);
  const st = useStore.getState();
  if (!block) return null;
  const codeLines = seg.split('\n').filter((l) => l.trim()).length;

  return (
    <div className={`block ${active ? 'active' : ''} ${isRec ? 'rec-anchor' : ''}`} style={{ marginLeft: depth * 18 }} onMouseDown={() => st.setActive(id)}>
      <div className="block-head">
        <span className="block-index">{index}</span>
        {block.flag && <span className={`badge ${block.flag}`}>{block.flag}</span>}
        {block.codeEdited && <span className="badge code-edited" title="Code for this block was edited directly">code edited</span>}
        <span className="block-meta">{codeLines ? `${codeLines} line${codeLines > 1 ? 's' : ''}` : 'no code'}</span>
        <span className="spacer" />
        <div className="block-tools">
          <button title="List Steps: break this block's code into sub-prompts" disabled={busy || codeLines < 2} onClick={() => st.listSteps(id)}>
            {busyHere ? '…' : 'List steps'}
          </button>
          <button title="Revision history" disabled={revCount < 1} onClick={() => st.openHistory(id)}>History{revCount > 1 ? ` (${revCount})` : ''}</button>
          <button title="Add block below (Alt+Enter)" onClick={() => st.addSibling(id)}>+</button>
          <button title="Add sub-block" onClick={() => st.addChild(id)}>+↳</button>
          <button title="Move up (Alt+↑)" onClick={() => st.moveBlock(id, -1)}>↑</button>
          <button title="Move down (Alt+↓)" onClick={() => st.moveBlock(id, 1)}>↓</button>
          <button title="Outdent (Alt+←)" onClick={() => st.outdent(id)}>⇤</button>
          <button title="Indent (Alt+→)" onClick={() => st.indent(id)}>⇥</button>
          <button title="Duplicate" onClick={() => st.duplicateBlock(id)}>⧉</button>
          <button title="Delete block and its sub-blocks" className="danger" onClick={() => st.deleteBlock(id)}>✕</button>
        </div>
      </div>
      <BlockEditor blockId={id} />
    </div>
  );
}

export function PromptTree() {
  const tree = useStore((s) => s.tree);
  const flat = flatten(tree);
  return (
    <div className="tree">
      {flat.map((f) => (
        <BlockView key={f.block.id} id={f.block.id} index={f.index} depth={f.depth} />
      ))}
      <button className="add-root" onClick={() => useStore.getState().addSibling(tree.rootIds[tree.rootIds.length - 1] ?? null)}>
        + Add top-level block
      </button>
    </div>
  );
}
