import type { Cell, CellOutput, Notebook } from "../types";

const joinSrc = (s: unknown): string => (Array.isArray(s) ? s.join("") : typeof s === "string" ? s : "");

/** Parse a Jupyter .ipynb (nbformat 4) into the notebook representation. */
export function parseIpynb(json: unknown, name: string): Notebook {
  const nb = json as { cells?: any[] };
  if (!nb || !Array.isArray(nb.cells)) throw new Error("Not a Jupyter notebook: missing 'cells'.");
  const cells: Cell[] = [];
  nb.cells.forEach((c, i) => {
    if (c.cell_type !== "code" && c.cell_type !== "markdown") return;
    const outputs: CellOutput[] = [];
    for (const o of c.outputs ?? []) {
      if (o.output_type === "stream") outputs.push({ kind: "text", text: joinSrc(o.text) });
      else if (o.output_type === "error")
        outputs.push({ kind: "error", text: `${o.ename}: ${o.evalue}` });
      else if (o.data) {
        const d = o.data;
        const img = ["image/png", "image/jpeg"].find((m) => d[m]);
        if (img) outputs.push({ kind: "image", mime: img, data: joinSrc(d[img]).replace(/\s/g, "") });
        else if (d["image/svg+xml"])
          outputs.push({ kind: "image", mime: "image/svg+xml", data: btoa(unescape(encodeURIComponent(joinSrc(d["image/svg+xml"])))) });
        else if (d["text/html"] && /<table/i.test(joinSrc(d["text/html"])))
          outputs.push({ kind: "table", html: joinSrc(d["text/html"]) });
        else if (d["text/plain"]) outputs.push({ kind: "text", text: joinSrc(d["text/plain"]) });
      }
    }
    cells.push({ id: c.id ?? `cell-${i}`, type: c.cell_type, source: joinSrc(c.source), outputs });
  });
  return { name, version: 1, cells };
}

/** Very small HTML sanitiser for table outputs: keep only table markup. */
export function sanitizeTableHtml(html: string): string {
  const allowed = /^(table|thead|tbody|tr|th|td)$/i;
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/?([a-z0-9]+)[^>]*>/gi, (m, tag: string) =>
      allowed.test(tag) ? (m.startsWith("</") ? `</${tag.toLowerCase()}>` : `<${tag.toLowerCase()}>`) : "",
    );
}
