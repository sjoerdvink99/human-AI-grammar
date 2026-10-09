import { setState, useStore, type Tool } from '../store.ts';

interface ToolDef { id: Tool; label: string; icon: string; hint: string; group: string }

export const TOOLS: ToolDef[] = [
  { id: 'pen', label: 'Draw', icon: '✎', group: 'Canvas', hint: 'Drag to draw strokes on the canvas.' },
  { id: 'tag', label: 'Local tag', icon: '⌖', group: 'Canvas', hint: 'Click to pin a concept tag at a spot. Click a tag to edit it (empty = remove).' },
  { id: 'select', label: 'Select', icon: '⬚', group: 'Canvas', hint: 'Click or drag-select items. Drag to move, corner handle to resize, Delete to remove.' },
  { id: 'generate', label: 'Region → sketch', icon: '▣', group: 'Generate', hint: 'Drag a rectangle around your strokes, pick a style, then Generate.' },
  { id: 'semantic', label: 'Semantic path', icon: '〰', group: 'Generate', hint: 'Drag a path through your local tags. Sketches appear along it, blending nearby tags by proximity.' },
  { id: 'stamp', label: 'Stamp', icon: '◉', group: 'Generate', hint: 'Click anywhere: a sketch of the tags near that spot (plus global tags) is stamped there.' },
  { id: 'transform', label: 'Transform path', icon: '⇝', group: 'Paths from a sketch', hint: 'Click sketch(es) to select (shift = add), then drag a path toward local tags. Sketches morph toward the tags along the path.' },
  { id: 'variation', label: 'Variation path', icon: '⁂', group: 'Paths from a sketch', hint: 'Click a sketch, then drag a path away from it. The farther from the sketch, the more different the variation.' },
  { id: 'style', label: 'Style path', icon: '≋', group: 'Paths from a sketch', hint: 'Click a sketch, then drag a path. Zig-zag = angular, smooth = flowing; downward = denser, upward = sparser; style grows along the path.' },
  { id: 'lens', label: 'Lens', icon: '⌕', group: 'Refine', hint: 'Drag a rectangle over any part of the canvas: the model re-imagines that region using nearby tags.' },
  { id: 'remix', label: 'Remix parts', icon: '✂', group: 'Refine', hint: 'Drag rectangles over parts of sketches to collect them, then “Compose collage” in the side panel.' },
];

export function Toolbar() {
  const tool = useStore((s) => s.tool);
  const sampleCount = useStore((s) => s.sampleCount);
  const showStrokes = useStore((s) => s.showStrokes);
  const groups = [...new Set(TOOLS.map((t) => t.group))];
  return (
    <nav className="toolbar">
      {groups.map((g) => (
        <div key={g} className="tool-group">
          <div className="group-label">{g}</div>
          {TOOLS.filter((t) => t.group === g).map((t) => (
            <button key={t.id} className={t.id === tool ? 'tool on' : 'tool'} title={t.hint}
              onClick={() => setState({ tool: t.id, sourceSelection: null })}>
              <span className="icon">{t.icon}</span>{t.label}
            </button>
          ))}
        </div>
      ))}
      <div className="tool-group">
        <div className="group-label">Path samples</div>
        <input type="range" min={2} max={6} value={sampleCount} onChange={(e) => setState({ sampleCount: Number(e.target.value) })} />
        <div className="muted small">{sampleCount} sketches per path</div>
      </div>
      <label className="small check">
        <input type="checkbox" checked={showStrokes} onChange={(e) => setState({ showStrokes: e.target.checked })} /> show my strokes
      </label>
    </nav>
  );
}

export function ToolHint() {
  const tool = useStore((s) => s.tool);
  const t = TOOLS.find((x) => x.id === tool)!;
  return <div className="hint"><b>{t.label}:</b> {t.hint} <span className="muted">· Space-drag or scroll to pan, ⌘/ctrl+scroll to zoom</span></div>;
}
