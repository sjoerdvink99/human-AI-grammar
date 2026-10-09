import { usePage, useStore } from '../store.ts';
import { STYLE_CHOICES, type StyleChoice } from '../../shared/types.ts';
import { canRegenerate, generateFromSelection, regenerate, runAnalyze, runRedraw } from '../processes.ts';
import { notify } from '../notify.ts';
import type { ImageItem } from '../types.ts';

const HINTS: Record<string, string> = {
  select: 'Click or drag to select. Shift adds. Space-drag or scroll to pan, ⌘/Ctrl-scroll to zoom. Hover an item for provenance.',
  draw: 'Draw freehand sketches.',
  text: 'Click to add a text note.',
  tag: 'Click to place a local tag. Tags influence generation by proximity.',
  semantic: 'Draw a path across the canvas near your tags. Bars show the tag weights at each sample.',
  transform: 'With a source selected, draw a path near tags; the source is transformed along it.',
  variation: 'With a design selected, draw a path starting near it; farther = more divergent.',
  style: 'With a style reference selected, draw a path; content under the path is restyled (near = high fidelity).',
  stamp: 'Click to stamp an image generated from global tags and nearby local tags.',
  lens: 'Drag a square lens over existing content to remix it in place.',
  crop: 'Drag over sketches to cut parts into the recompose tray.',
};

const run = (fn: () => Promise<unknown>) => () => {
  fn().catch((e) => notify((e as Error).message));
};

export function ContextBar() {
  const page = usePage();
  const tool = useStore((s) => s.tool);
  const selection = useStore((s) => s.selection);
  const styleChoice = useStore((s) => s.styleChoice);
  const refineItemId = useStore((s) => s.refineItemId);
  const crops = useStore((s) => s.crops);
  const set = useStore((s) => s.set);
  const sel = page.items.filter((i) => selection.includes(i.id));
  const visualSel = sel.filter((i) => i.kind !== 'tag');
  const single = sel.length === 1 && sel[0].kind === 'image' && sel[0].status !== 'pending' ? (sel[0] as ImageItem) : null;
  const generated = single && !!single.versions?.length;
  const refining = single && refineItemId === single.id;
  const vi = single ? single.versionIndex ?? (single.versions?.length ?? 1) - 1 : 0;
  const overlayCount = single?.versions?.[vi]?.overlay.length ?? 0;

  const setVersion = (k: number) => {
    if (!single?.versions) return;
    const v = single.versions[k];
    useStore.getState().updateItem(single.id, { versionIndex: k, svg: v.svg } as Partial<ImageItem>);
  };

  return (
    <div className="contextbar">
      <span className="hint">{refining ? 'Draw your changes over the sketch, then press “Revise sketch”.' : HINTS[tool]}</span>
      <div className="actions">
        {visualSel.length > 0 && (
          <span className="action-group" title="Process 2 — generate a sketch from the selected content">
            <select value={styleChoice} onChange={(e) => set('styleChoice', e.target.value as StyleChoice)}>
              {STYLE_CHOICES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <button className="primary" onClick={run(generateFromSelection)}>
              ✦ Generate sketch
            </button>
          </span>
        )}
        {generated && (
          <span className="action-group" title="Process 10 — iterative sketch refinement">
            <button className={refining ? 'active' : ''} onClick={() => set('refineItemId', refining ? null : single!.id)}>
              ✎ {refining ? 'Stop drawing' : 'Draw over'}
            </button>
            {overlayCount > 0 && (
              <>
                <button className="primary" disabled={!!single!.busy} onClick={run(() => runRedraw(single!.id))}>
                  ↻ Revise sketch
                </button>
                <button
                  onClick={() => {
                    const versions = [...single!.versions!];
                    versions[vi] = { ...versions[vi], overlay: [] };
                    useStore.getState().updateItem(single!.id, { versions } as Partial<ImageItem>);
                  }}
                >
                  Clear marks
                </button>
              </>
            )}
            {single!.versions!.length > 1 && (
              <span className="versions">
                <button disabled={vi === 0} onClick={() => setVersion(vi - 1)}>
                  ◀
                </button>
                v{vi + 1}/{single!.versions!.length}
                <button disabled={vi === single!.versions!.length - 1} onClick={() => setVersion(vi + 1)}>
                  ▶
                </button>
              </span>
            )}
          </span>
        )}
        {single && single.status === 'error' && canRegenerate(single.id) && (
          <button onClick={() => regenerate(single.id)}>↻ Retry</button>
        )}
        {generated && canRegenerate(single!.id) && (
          <button title="Run the same request again" onClick={() => regenerate(single!.id)}>
            ⟳ Regenerate
          </button>
        )}
        {single && single.status === 'ready' && (
          <button title="Process 14 — vision-language analysis incl. handwriting" disabled={!!single.busy} onClick={run(() => runAnalyze(single.id))}>
            👁 Analyze
          </button>
        )}
        {sel.length > 0 && (
          <button
            className="danger"
            onClick={() => {
              useStore.getState().removeItems(selection);
              useStore.getState().commit('delete');
            }}
          >
            🗑
          </button>
        )}
        {crops.length > 0 && (
          <button className="primary" onClick={() => set('composerOpen', true)} title="Process 9 — recompose parts">
            ✂ Recompose ({crops.length})
          </button>
        )}
      </div>
    </div>
  );
}
