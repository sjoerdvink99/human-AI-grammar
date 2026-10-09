import { describe, expect, it } from "vitest";
import { DATASET, generateDataset } from "../server/dataset.ts";
import { runFunctions } from "../server/insightFunctions.ts";
import { renderBeamer } from "../server/latex.ts";
import { applyFilter, captureSelectionContext } from "../shared/selection.ts";
import { extractJson } from "../server/llm.ts";

describe("dataset (data_1)", () => {
  it("is deterministic and well-formed", () => {
    expect(generateDataset()).toEqual(DATASET);
    expect(DATASET).toHaveLength(240);
    for (const r of DATASET) {
      expect(r.rating).toBeGreaterThanOrEqual(1);
      expect(r.rating).toBeLessThanOrEqual(5);
      expect(r.text.length).toBeGreaterThan(5);
    }
  });
});

describe("tool_1 selection handling", () => {
  it("filters and captures selection_context", () => {
    const filter = { city: ["Lisbon"] };
    const ids = applyFilter(DATASET, filter);
    expect(ids.length).toBeGreaterThan(10);
    const ctx = captureSelectionContext(DATASET, { view: "bar", kind: "category", description: "city Lisbon", filter, ids }, ["bar"]);
    expect(ctx.selection.count).toBe(ids.length);
    expect(Object.keys(ctx.selected.cityCounts)).toEqual(["Lisbon"]);
    expect(ctx.total).toBe(240);
    expect(ctx.selected.rating.mean).toBeLessThan(ctx.overall.rating.mean); // planted noise effect
  });
});

describe("tool_2 insight functions", () => {
  const sel = DATASET.filter((r) => r.city === "Paris");
  it("computes every catalog function", () => {
    const out = runFunctions(
      [
        { name: "compare_mean", args: { field: "rating" } },
        { name: "correlation", args: {} },
        { name: "outliers", args: { field: "price" } },
        { name: "category_share", args: { field: "category" } },
        { name: "trend", args: { field: "price" } },
        { name: "extreme_items", args: { field: "rating", direction: "low", k: 3 } },
      ],
      sel,
      DATASET,
    );
    expect(out.map((o) => o.function)).toEqual(["compare_mean", "correlation", "outliers", "category_share", "trend", "extreme_items"]);
    expect(out.every((o) => o.description.length > 10)).toBe(true);
    expect(out[5].ids).toHaveLength(3);
    const selIds = new Set(sel.map((r) => r.id));
    expect(out.every((o) => o.ids.every((id) => selIds.has(id)))).toBe(true);
  });
  it("sanitises bad arguments", () => {
    const [o] = runFunctions([{ name: "compare_mean", args: { field: "nonsense" } }], sel, DATASET);
    expect(o.args.field).toBe("rating");
  });
  it("returns nothing for an empty selection", () => {
    expect(runFunctions([{ name: "correlation", args: {} }], [], DATASET)).toEqual([]);
  });
});

describe("tool_1 LaTeX rendering (report)", () => {
  it("renders Beamer frames, lists, emphasis and figures", () => {
    const tex = String.raw`\documentclass{beamer}
\title{Hotel \& Ratings}
\begin{document}
\begin{frame}\titlepage\end{frame}
\begin{frame}{Lisbon is noisy}
\begin{itemize}
\item \textbf{55\%} mention noise
\item Mean rating 2.9 vs 3.5 % comment
\end{itemize}
\includegraphics[width=0.8\linewidth]{step1_1}
\end{frame}
\begin{frame}
\frametitle{Conclusions}
Plain \emph{text} -- done.
\end{frame}
\end{document}`;
    const slides = renderBeamer(tex, { step1_1: "data:image/svg+xml;base64,AAA" });
    expect(slides).toHaveLength(3);
    expect(slides[0].html).toContain("Hotel &amp; Ratings");
    expect(slides[1].title).toBe("Lisbon is noisy");
    expect(slides[1].html).toContain("<li><p><strong>55%</strong> mention noise</p></li>");
    expect(slides[1].html).not.toContain("comment");
    expect(slides[1].html).toContain('<img class="slide-img" src="data:image/svg+xml;base64,AAA"');
    expect(slides[2].title).toBe("Conclusions");
    expect(slides[2].html).toContain("<em>text</em> – done.");
  });
  it("flags missing figures", () => {
    const slides = renderBeamer(String.raw`\begin{frame}{A}\includegraphics{nope}\end{frame}`, {});
    expect(slides[0].html).toContain("missing figure");
  });
});

describe("model output parsing", () => {
  it("extracts JSON from fenced text", () => {
    expect(extractJson('Here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});
