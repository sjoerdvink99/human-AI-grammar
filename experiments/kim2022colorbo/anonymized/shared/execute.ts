// [tool_3 execute]: turns the current tiles into a runnable HTML prototype (r14).
import { ComponentClass, HEIGHT, Tile, WIDTH } from './types.js';

const LABELS: Record<ComponentClass, string> = {
  button: 'Button',
  text_input: '',
  checkbox: '',
  image: '',
  text: 'Lorem ipsum dolor sit amet',
};

/** HTML for one widget of a given class at the tile's size (the "visual" of a tile). */
export function widgetHtml(tile: Tile, index = 0): string {
  const { w, h } = tile.box;
  const font = Math.max(10, Math.min(18, Math.round(h * 0.45)));
  switch (tile.cls) {
    case 'button':
      return `<button class="w-button" style="width:${w}px;height:${h}px;font-size:${font}px" onclick="this.classList.toggle('pressed')">${LABELS.button} ${index + 1}</button>`;
    case 'text_input':
      return `<input class="w-input" style="width:${w}px;height:${h}px;font-size:${font}px" placeholder="Type here…" />`;
    case 'checkbox': {
      const s = Math.min(w, h);
      return `<input type="checkbox" class="w-check" style="width:${s}px;height:${s}px;margin:0" />`;
    }
    case 'image':
      return `<div class="w-image" style="width:${w}px;height:${h}px"><svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none"><rect width="100" height="100" fill="#e4e8ef"/><path d="M0 100 L35 55 L55 75 L70 60 L100 100Z" fill="#b8c2d3"/><circle cx="75" cy="28" r="9" fill="#cfd6e2"/></svg></div>`;
    case 'text': {
      const words = Math.max(1, Math.round(w / (font * 3.2)));
      const txt = LABELS.text.split(' ').concat('consectetur adipiscing elit sed do eiusmod tempor'.split(' '));
      return `<p class="w-text" style="width:${w}px;font-size:${font}px">${txt.slice(0, words).join(' ')}</p>`;
    }
  }
}

export const WIDGET_CSS = `
.w-button{border:0;border-radius:6px;background:#3d63dd;color:#fff;cursor:pointer;font-family:inherit}
.w-button.pressed{background:#2a46a3}
.w-input{box-sizing:border-box;border:1px solid #9aa3b2;border-radius:4px;padding:0 8px;font-family:inherit}
.w-check{accent-color:#3d63dd}
.w-image{border-radius:4px;overflow:hidden}
.w-text{margin:0;color:#222;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
`;

/** Build and return the full prototype document from the tiles currently in effect. */
export function executePrototype(tiles: Tile[]): string {
  const sorted = [...tiles].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  const counters: Partial<Record<ComponentClass, number>> = {};
  const items = sorted
    .map((t) => {
      const i = counters[t.cls] ?? 0;
      counters[t.cls] = i + 1;
      return `<div class="slot" data-tile="${t.id}" style="left:${t.box.x}px;top:${t.box.y}px">${widgetHtml(t, i)}</div>`;
    })
    .join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Prototype</title><style>
html,body{margin:0;font-family:system-ui,sans-serif;background:#fff}
.screen{position:relative;width:${WIDTH}px;height:${HEIGHT}px;margin:0 auto}
.slot{position:absolute;display:flex;align-items:center}
${WIDGET_CSS}</style></head><body><div class="screen">
${items}
</div></body></html>`;
}
