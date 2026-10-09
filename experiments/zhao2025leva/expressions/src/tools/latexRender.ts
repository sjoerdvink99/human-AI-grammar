// Process 5 [tool_1 execute]: report_latex -> report (visual).
// No TeX distribution is assumed, so this deterministic renderer turns the LaTeX subset that the
// translate prompt allows into HTML. Unknown commands degrade gracefully: their argument text is kept.

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Read a balanced {…} group starting at s[i] === '{'. Returns [content, indexAfter]. */
function group(s: string, i: number): [string, number] {
  if (s[i] !== '{') return ['', i];
  let depth = 0;
  for (let k = i; k < s.length; k++) {
    if (s[k] === '\\') { k++; continue; }
    if (s[k] === '{') depth++;
    else if (s[k] === '}' && --depth === 0) return [s.slice(i + 1, k), k + 1];
  }
  return [s.slice(i + 1), s.length];
}
function optional(s: string, i: number): [string, number] {
  if (s[i] !== '[') return ['', i];
  const end = s.indexOf(']', i);
  return end < 0 ? ['', i] : [s.slice(i + 1, end), end + 1];
}
function skipWs(s: string, i: number) {
  while (s[i] === ' ' || s[i] === '\n' || s[i] === '\t') i++;
  return i;
}

interface Ctx {
  figures: Record<string, string>; // figure name -> image URL
  labels: Map<string, string>;
  title: string; author: string; date: string;
  sec: number; sub: number; fig: number;
}

function inline(s: string, ctx: Ctx): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\') {
      const n = s[i + 1];
      if (n === '\\') { out += '<br/>'; i++; continue; }
      if (n && '%&$_#{}'.includes(n)) { out += esc(n); i++; continue; }
      if (n === ',' || n === ' ') { out += ' '; i++; continue; }
      const m = /^[a-zA-Z]+\*?/.exec(s.slice(i + 1));
      if (!m) { i++; continue; }
      const name = m[0].replace('*', '');
      let j = i + 1 + m[0].length;
      const wrap: Record<string, [string, string]> = {
        textbf: ['<strong>', '</strong>'], emph: ['<em>', '</em>'], textit: ['<em>', '</em>'],
        texttt: ['<code>', '</code>'], underline: ['<u>', '</u>'], textsc: ['<span style="font-variant:small-caps">', '</span>'],
        footnote: [' <span class="footnote">(', ')</span>'],
      };
      if (wrap[name]) {
        const [g, k] = group(s, j);
        out += wrap[name][0] + inline(g, ctx) + wrap[name][1];
        i = k - 1;
      } else if (name === 'ref' || name === 'eqref') {
        const [g, k] = group(s, j);
        out += esc(ctx.labels.get(g) ?? '?');
        i = k - 1;
      } else if (name === 'cite') {
        const [, k] = group(s, j);
        out += '[ref]';
        i = k - 1;
      } else if (name === 'url') {
        const [g, k] = group(s, j);
        out += `<code>${esc(g)}</code>`;
        i = k - 1;
      } else if (name === 'href') {
        const [, k1] = group(s, j);
        const [g2, k2] = group(s, k1);
        out += inline(g2, ctx);
        i = k2 - 1;
      } else {
        const sym: Record<string, string> = { ldots: '…', dots: '…', LaTeX: 'LaTeX', TeX: 'TeX', today: new Date().toLocaleDateString(), times: '×', pm: '±', approx: '≈', geq: '≥', leq: '≤', ge: '≥', le: '≤', rightarrow: '→', to: '→', alpha: 'α', beta: 'β', mu: 'μ', sigma: 'σ', rho: 'ρ', quad: ' ', noindent: '', centering: '', newline: '<br/>', par: '<br/>', medskip: '', smallskip: '', bigskip: '', hline: '' };
        if (name in sym) { out += sym[name]; i = j - 1; continue; }
        // unknown command: drop optional arg, keep group contents
        [, j] = optional(s, j);
        if (s[j] === '{') {
          const [g, k] = group(s, j);
          out += inline(g, ctx);
          i = k - 1;
        } else i = j - 1;
      }
      continue;
    }
    if (c === '$') {
      const end = s.indexOf('$', i + 1);
      if (end > i) { out += `<i>${inline(s.slice(i + 1, end), ctx).replace(/\^(-?\w+)/g, '<sup>$1</sup>').replace(/_(\w)/g, '<sub>$1</sub>')}</i>`; i = end; continue; }
    }
    if (c === '{' || c === '}') continue;
    if (c === '~') { out += '&nbsp;'; continue; }
    if (s.startsWith('---', i)) { out += '—'; i += 2; continue; }
    if (s.startsWith('--', i)) { out += '–'; i += 1; continue; }
    if (s.startsWith('``', i)) { out += '“'; i += 1; continue; }
    if (s.startsWith("''", i)) { out += '”'; i += 1; continue; }
    out += esc(c);
  }
  return out;
}

function findEnd(s: string, env: string, from: number): number {
  const re = new RegExp(`\\\\(begin|end)\\{${env.replace('*', '\\*')}\\}`, 'g');
  re.lastIndex = from;
  let depth = 1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    depth += m[1] === 'begin' ? 1 : -1;
    if (depth === 0) return m.index;
  }
  return s.length;
}

function renderEnv(env: string, inner: string, ctx: Ctx): string {
  switch (env) {
    case 'itemize':
    case 'enumerate': {
      const tag = env === 'itemize' ? 'ul' : 'ol';
      // split on top-level \item
      const items: string[] = [];
      let depth = 0, last = -1;
      const re = /\\(begin|end)\{[^}]+\}|\\item\b/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(inner))) {
        if (m[1] === 'begin') depth++;
        else if (m[1] === 'end') depth--;
        else if (depth === 0) {
          if (last >= 0) items.push(inner.slice(last, m.index));
          last = m.index + m[0].length;
        }
      }
      if (last >= 0) items.push(inner.slice(last));
      return `<${tag}>${items.map((it) => `<li>${body(it.replace(/^\s*\[[^\]]*\]/, ''), ctx, true)}</li>`).join('')}</${tag}>`;
    }
    case 'abstract':
      return `<div class="abstract"><div class="abstract-title">Abstract</div>${body(inner, ctx)}</div>`;
    case 'figure':
    case 'figure*': {
      ctx.fig++;
      const gm = /\\includegraphics(?:\[[^\]]*\])?\{([^}]*)\}/.exec(inner);
      const name = gm?.[1]?.replace(/\.(png|pdf|jpg|svg)$/, '') ?? '';
      const ci = inner.indexOf('\\caption');
      const cap = ci >= 0 ? group(inner, skipWs(inner, ci + 8))[0] : '';
      const src = ctx.figures[name];
      const img = src ? `<img src="${src}" alt="${esc(name)}"/>` : `<div class="missing-fig">[missing figure ${esc(name)}]</div>`;
      return `<figure>${img}<figcaption><strong>Figure ${ctx.fig}.</strong> ${inline(cap, ctx)}</figcaption></figure>`;
    }
    case 'center':
      return `<div style="text-align:center">${body(inner, ctx)}</div>`;
    case 'quote':
    case 'quotation':
      return `<blockquote>${body(inner, ctx)}</blockquote>`;
    case 'verbatim':
      return `<pre>${esc(inner)}</pre>`;
    default:
      return `<div class="env-${esc(env)}">${body(inner, ctx)}</div>`;
  }
}

function body(src: string, ctx: Ctx, tight = false): string {
  const out: string[] = [];
  let para = '';
  const flush = () => {
    if (para.trim()) out.push(tight && !out.length ? inline(para.trim(), ctx) : `<p>${inline(para.trim(), ctx)}</p>`);
    para = '';
  };
  for (let i = 0; i < src.length; i++) {
    if (src.startsWith('\\begin{', i)) {
      const [env, k] = group(src, i + 6);
      let j = k;
      [, j] = optional(src, j); // e.g. figure placement [h]
      const end = findEnd(src, env, j);
      flush();
      out.push(renderEnv(env, src.slice(j, end), ctx));
      i = end + `\\end{${env}}`.length - 1;
      continue;
    }
    const sm = /^\\(section|subsection|subsubsection|paragraph)\*?(?=\{)/.exec(src.slice(i));
    if (sm) {
      const [g, k] = group(src, i + sm[0].length);
      flush();
      if (sm[1] === 'section') { ctx.sec++; ctx.sub = 0; out.push(`<h2>${ctx.sec} ${inline(g, ctx)}</h2>`); }
      else if (sm[1] === 'subsection') { ctx.sub++; out.push(`<h3>${ctx.sec}.${ctx.sub} ${inline(g, ctx)}</h3>`); }
      else out.push(`<h4>${inline(g, ctx)}</h4>`);
      i = k - 1;
      continue;
    }
    if (src.startsWith('\\maketitle', i)) {
      flush();
      out.push(`<header class="doc-title"><h1>${inline(ctx.title, ctx)}</h1>${ctx.author ? `<div>${inline(ctx.author, ctx)}</div>` : ''}${ctx.date ? `<div>${inline(ctx.date, ctx)}</div>` : ''}</header>`);
      i += 9;
      continue;
    }
    const lm = /^\\label\{[^}]*\}/.exec(src.slice(i));
    if (lm) { i += lm[0].length - 1; continue; }
    if (src[i] === '\n' && /^\n[ \t]*\n/.test(src.slice(i))) { flush(); continue; }
    para += src[i];
  }
  flush();
  return out.join('\n');
}

export function stripComments(latex: string): string {
  return latex.split('\n').map((l) => l.replace(/(^|[^\\])%.*$/, '$1')).join('\n');
}

export function renderLatex(latex: string, figures: Record<string, string>): string {
  const src = stripComments(latex);
  const pre = (cmd: string) => {
    const i = src.indexOf(`\\${cmd}{`);
    return i >= 0 ? group(src, i + cmd.length + 1)[0] : '';
  };
  const ctx: Ctx = { figures, labels: new Map(), title: pre('title'), author: pre('author'), date: pre('date').replace('\\today', new Date().toLocaleDateString()), sec: 0, sub: 0, fig: 0 };
  // pre-pass: number figure and section labels so \ref works
  let fig = 0, sec = 0;
  const re = /\\begin\{figure\*?\}|\\section\*?\{|\\label\{([^}]*)\}/g;
  let m: RegExpExecArray | null;
  let lastKind = '';
  while ((m = re.exec(src))) {
    if (m[0].startsWith('\\begin')) { fig++; lastKind = 'fig'; }
    else if (m[0].startsWith('\\section')) { sec++; lastKind = 'sec'; }
    else if (m[1]) ctx.labels.set(m[1], String(lastKind === 'fig' ? fig : sec));
  }
  const b = src.indexOf('\\begin{document}');
  const e = src.lastIndexOf('\\end{document}');
  const doc = b >= 0 ? src.slice(b + '\\begin{document}'.length, e > b ? e : undefined) : src;
  return `<article class="latex-doc">${body(doc, ctx)}</article>`;
}
