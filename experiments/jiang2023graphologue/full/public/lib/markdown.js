// [tool translate] markdown_outlines -> outlines (rendered HTML). Small, safe subset renderer.

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
}

/**
 * @param {string} md
 * @returns {string} HTML
 */
export function renderMarkdown(md) {
  const lines = md.replace(/\r/g, '').replace(/^```\w*\n?|```\s*$/g, '').split('\n');
  let html = '';
  /** @type {{indent:number, tag:string}[]} */ const stack = [];
  const closeTo = (indent) => {
    while (stack.length && stack[stack.length - 1].indent > indent) html += `</li></${stack.pop()?.tag}>`;
  };
  for (const raw of lines) {
    if (!raw.trim()) continue;
    const h = /^\s*(#{1,6})\s+(.*)$/.exec(raw);
    const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(raw);
    if (h) {
      closeTo(-1);
      const lvl = Math.min(6, h[1].length + 1);
      html += `<h${lvl}>${inline(h[2])}</h${lvl}>`;
    } else if (li) {
      const indent = li[1].replace(/\t/g, '  ').length;
      const tag = /\d/.test(li[2]) ? 'ol' : 'ul';
      const top = stack[stack.length - 1];
      if (!top || indent > top.indent) { html += `<${tag}><li>`; stack.push({ indent, tag }); }
      else {
        closeTo(indent);
        const t = stack[stack.length - 1];
        if (t && t.indent === indent) html += '</li><li>';
        else { html += `<${tag}><li>`; stack.push({ indent, tag }); }
      }
      html += inline(li[3]);
    } else {
      closeTo(-1);
      html += `<p>${inline(raw.trim())}</p>`;
    }
  }
  closeTo(-1);
  return html;
}
