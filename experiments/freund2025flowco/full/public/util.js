export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export async function api(method, url, body) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

let toastTimer;
export function toast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast${isError ? ' error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), isError ? 6000 : 2500);
}

// --- minimal Python highlighter (formal media) ---
const KW = new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(' '));
const BI = new Set('pd np plt len range print sum min max abs sorted list dict set tuple str int float bool isinstance enumerate zip map filter round any all'.split(' '));
export function highlightPython(code) {
  const re = /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|[rfbu]?"(?:\\.|[^"\\\n])*"|[rfbu]?'(?:\\.|[^'\\\n])*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)/g;
  let out = '', last = 0, m, prevDef = false;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index));
    const [tok, com, str, num, word] = m;
    if (com) out += `<span class="tok-com">${esc(tok)}</span>`;
    else if (str) out += `<span class="tok-str">${esc(tok)}</span>`;
    else if (num) out += `<span class="tok-num">${tok}</span>`;
    else if (KW.has(word)) out += `<span class="tok-kw">${word}</span>`;
    else if (prevDef) out += `<span class="tok-fn">${word}</span>`;
    else if (BI.has(word)) out += `<span class="tok-bi">${word}</span>`;
    else out += esc(word);
    prevDef = word === 'def';
    last = m.index + tok.length;
  }
  return out + esc(code.slice(last));
}

// --- tiny markdown for chat answers ---
export function md(text) {
  const lines = esc(text).split('\n');
  let html = '', inList = false;
  for (const l of lines) {
    const li = l.match(/^\s*[-*]\s+(.*)/);
    if (li) { if (!inList) { html += '<ul>'; inList = true; } html += `<li>${inline(li[1])}</li>`; continue; }
    if (inList) { html += '</ul>'; inList = false; }
    if (l.trim()) html += `<p>${inline(l.replace(/^#+\s*/, ''))}</p>`;
  }
  return html + (inList ? '</ul>' : '');
}
const inline = s => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');

export function valueTable(summary) {
  if (!summary) return '';
  if (summary.type === 'DataFrame') {
    const head = `<tr><th></th>${summary.columns.map(c => `<th>${esc(c)}<div class="muted" style="font-weight:400">${esc(summary.dtypes[c] || '')}</div></th>`).join('')}</tr>`;
    const rows = summary.rows.map((r, i) => `<tr><td class="muted">${esc(summary.index[i])}</td>${r.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('');
    return `<div class="muted" style="margin-bottom:4px">DataFrame · ${summary.shape[0]} rows × ${summary.shape[1]} columns${summary.shape[0] > summary.rows.length ? ` (first ${summary.rows.length})` : ''}</div><div class="value-scroll"><table class="data">${head}${rows}</table></div>`;
  }
  if (summary.type === 'Series') {
    return `<div class="muted" style="margin-bottom:4px">Series “${esc(summary.name)}” · ${summary.length} items · ${esc(summary.dtype)}</div><div class="value-scroll"><table class="data">${summary.items.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table></div>`;
  }
  if (summary.type === 'Figure') return '';
  const v = summary.value;
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    return `<div class="muted" style="margin-bottom:4px">${esc(summary.type)}</div><div class="value-scroll"><table class="data">${Object.entries(v).map(([k, x]) => `<tr><td>${esc(k)}</td><td>${esc(typeof x === 'object' ? JSON.stringify(x) : x)}</td></tr>`).join('')}</table></div>`;
  }
  return `<div class="muted">${esc(summary.type)}</div><pre class="code small">${esc(JSON.stringify(v, null, 2))}</pre>`;
}

export function shortSummary(node) {
  const r = node.result;
  if (!r) return node.code ? 'not run' : node.requirement ? 'no code' : 'not built';
  if (r.status === 'error') return `${r.stage} error`;
  if (r.status === 'blocked') return 'blocked by upstream error';
  const s = r.summary || {};
  if (s.type === 'DataFrame') return `DataFrame ${s.shape[0]}×${s.shape[1]}`;
  if (s.type === 'Series') return `Series (${s.length})`;
  if (s.type === 'Figure') return 'plot';
  const v = JSON.stringify(s.value);
  return `${s.type}: ${v && v.length > 18 ? v.slice(0, 18) + '…' : v}`;
}
