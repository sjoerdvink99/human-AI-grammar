// P5 [tool_1 execute]: report_latex → report.
// No TeX engine is assumed to be installed, so this deterministic renderer turns the Beamer subset
// the model is asked to use into HTML slides.
import type { Slide } from "../shared/types.ts";

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Read a balanced {...} group starting at s[i] === "{". Returns [content, indexAfter]. */
function readGroup(s: string, i: number): [string, number] {
  let depth = 0;
  for (let k = i; k < s.length; k++) {
    if (s[k] === "\\") { k++; continue; }
    if (s[k] === "{") depth++;
    else if (s[k] === "}") {
      depth--;
      if (depth === 0) return [s.slice(i + 1, k), k + 1];
    }
  }
  return [s.slice(i + 1), s.length];
}

function firstCommandArg(src: string, cmd: string): string | undefined {
  const re = new RegExp(`\\\\${cmd}(\\[[^\\]]*\\])?\\s*\\{`);
  const m = re.exec(src);
  if (!m) return undefined;
  return readGroup(src, m.index + m[0].length - 1)[0];
}

/** Inline LaTeX → HTML. */
export function inline(tex: string, images: Record<string, string>): string {
  let out = "";
  let i = 0;
  while (i < tex.length) {
    const c = tex[i];
    if (c === "%" && tex[i - 1] !== "\\") {
      const nl = tex.indexOf("\n", i);
      i = nl < 0 ? tex.length : nl;
      continue;
    }
    if (c === "\\") {
      const m = /^\\([a-zA-Z]+\*?|.)/.exec(tex.slice(i));
      if (!m) { i++; continue; }
      const name = m[1];
      i += m[0].length;
      if ("%&_$#{}".includes(name)) { out += escapeHtml(name); continue; }
      if (name === "\\") { out += "<br/>"; continue; }
      if (name === " " || name === ",") { out += " "; continue; }
      // optional arg
      let opt = "";
      const om = /^\s*\[([^\]]*)\]/.exec(tex.slice(i));
      if (om && ["includegraphics", "item"].includes(name)) { opt = om[1]; i += om[0].length; }
      const args: string[] = [];
      const takesArg = ["textbf", "emph", "textit", "texttt", "underline", "includegraphics", "url", "href", "textcolor", "alert", "structure", "small", "footnotesize"];
      const nArgs = name === "href" || name === "textcolor" ? 2 : takesArg.includes(name) ? 1 : 0;
      for (let a = 0; a < nArgs; a++) {
        const ws = /^\s*/.exec(tex.slice(i))![0].length;
        if (tex[i + ws] !== "{") break;
        const [g, next] = readGroup(tex, i + ws);
        args.push(g);
        i = next;
      }
      switch (name) {
        case "textbf": case "alert": case "structure": out += `<strong>${inline(args[0] ?? "", images)}</strong>`; break;
        case "emph": case "textit": out += `<em>${inline(args[0] ?? "", images)}</em>`; break;
        case "texttt": case "url": out += `<code>${inline(args[0] ?? "", images)}</code>`; break;
        case "underline": out += `<u>${inline(args[0] ?? "", images)}</u>`; break;
        case "href": out += inline(args[1] ?? "", images); break;
        case "textcolor": out += inline(args[1] ?? "", images); break;
        case "includegraphics": {
          const key = (args[0] ?? "").trim().replace(/\.(png|svg|jpg|pdf)$/i, "");
          const src = images[key];
          out += src ? `<img class="slide-img" src="${src}" alt="${escapeHtml(key)}"/>` : `<div class="slide-missing">[missing figure: ${escapeHtml(key)}]</div>`;
          void opt;
          break;
        }
        case "ldots": case "dots": out += "…"; break;
        case "textendash": out += "–"; break;
        case "textemdash": out += "—"; break;
        case "times": out += "×"; break;
        case "approx": out += "≈"; break;
        case "geq": out += "≥"; break;
        case "leq": out += "≤"; break;
        case "rightarrow": case "to": out += "→"; break;
        case "pm": out += "±"; break;
        case "sigma": out += "σ"; break;
        default: break; // unknown commands (\centering, \vspace…) are dropped
      }
      continue;
    }
    if (c === "{" || c === "}" || c === "$") { i++; continue; }
    if (c === "~") { out += "&nbsp;"; i++; continue; }
    if (tex.startsWith("---", i)) { out += "—"; i += 3; continue; }
    if (tex.startsWith("--", i)) { out += "–"; i += 2; continue; }
    if (tex.startsWith("``", i) || tex.startsWith("''", i)) { out += "\""; i += 2; continue; }
    out += escapeHtml(c);
    i++;
  }
  return out;
}

/** Block-level LaTeX (lists, paragraphs) → HTML. */
export function blocks(tex: string, images: Record<string, string>): string {
  const re = /\\begin\{(itemize|enumerate)\}([\s\S]*?)\\end\{\1\}/;
  let html = "";
  let rest = tex.replace(/\\(begin|end)\{(center|columns|column|block|figure)\}(\{[^}]*\})?(\[[^\]]*\])?/g, "");
  let m: RegExpExecArray | null;
  while ((m = re.exec(rest))) {
    html += paragraphs(rest.slice(0, m.index), images);
    const tag = m[1] === "itemize" ? "ul" : "ol";
    const items = m[2].split(/\\item\b/).slice(1);
    html += `<${tag}>${items.map((it) => `<li>${blocks(it.trim(), images)}</li>`).join("")}</${tag}>`;
    rest = rest.slice(m.index + m[0].length);
  }
  return html + paragraphs(rest, images);
}

function paragraphs(tex: string, images: Record<string, string>): string {
  return tex
    .split(/\n\s*\n/)
    .map((p) => inline(p, images).trim())
    .filter(Boolean)
    .map((p) => (p.startsWith("<img") || p.startsWith("<div") ? p : `<p>${p}</p>`))
    .join("");
}

/** Render a Beamer document to slides. */
export function renderBeamer(latex: string, images: Record<string, string>): Slide[] {
  const title = firstCommandArg(latex, "title") ?? "Report";
  const subtitle = firstCommandArg(latex, "subtitle");
  const author = firstCommandArg(latex, "author");
  const date = firstCommandArg(latex, "date");
  const body = latex.includes("\\begin{document}") ? latex.split("\\begin{document}")[1].split("\\end{document}")[0] : latex;
  const slides: Slide[] = [];
  const frameRe = /\\begin\{frame\}(\[[^\]]*\])?([\s\S]*?)\\end\{frame\}/g;
  let m: RegExpExecArray | null;
  while ((m = frameRe.exec(body))) {
    let content = m[2];
    let ftitle = "";
    const lead = /^\s*\{/.exec(content);
    if (lead) {
      const [g, next] = readGroup(content, lead[0].length - 1);
      ftitle = g;
      content = content.slice(next);
    }
    const ft = firstCommandArg(content, "frametitle");
    if (ft !== undefined) {
      ftitle = ft;
      content = content.replace(/\\frametitle\s*\{/, "\\frametitle{").replace(`\\frametitle{${ft}}`, "");
    }
    if (/\\titlepage|\\maketitle/.test(content)) {
      slides.push({
        title: inline(title, images),
        html: `<div class="slide-titlepage"><h1>${inline(title, images)}</h1>${subtitle ? `<h2>${inline(subtitle, images)}</h2>` : ""}${author ? `<p>${inline(author, images)}</p>` : ""}${date ? `<p>${inline(date, images)}</p>` : ""}</div>`,
      });
      continue;
    }
    slides.push({ title: inline(ftitle, images), html: blocks(content.trim(), images) });
  }
  if (!slides.length) slides.push({ title: inline(title, images), html: blocks(body, images) });
  return slides;
}
