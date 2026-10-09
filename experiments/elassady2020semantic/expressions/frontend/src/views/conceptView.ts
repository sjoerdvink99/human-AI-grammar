// concept_view: tool_4 translate (concept_hierarchy + word_positions -> visual),
// P3 human select (brush / click words), P4 target_region highlight, P5 projection_update.
import * as d3 from "d3";
import { api } from "../api";
import { conceptColor, conceptNodes, el, emit, setWorkspace, state, withBusy, wordOwner } from "../store";
import type { ProjectionUpdate, WordPosition } from "../types";

const METHODS: [ProjectionUpdate, string][] = [
  ["tsne", "t-SNE (local neighbourhoods)"],
  ["pca", "PCA (global linear)"],
  ["mds", "MDS (cosine distances)"],
  ["concept_lda", "Concept-separating (LDA)"],
];

let host: HTMLElement;
let lastVersion = -1;
let prevXY = new Map<string, [number, number]>();
let showContextLabels = true;

export function mountConceptView(container: HTMLElement) {
  host = container;
  window.addEventListener("resize", () => render());
}

export function render() {
  const ws = state.workspace;
  if (!ws || !host) return;
  host.innerHTML = "";

  // toolbar: P5 human specify (projection_update)
  const bar = el("div", { class: "panel-head" });
  bar.append(el("h3", {}, "Concept map"));
  const sel = el("select", { title: "Projection of the word embeddings" });
  for (const [v, label] of METHODS) sel.append(new Option(label, v, false, v === ws.projection_method));
  sel.onchange = () => withBusy("Re-projecting words…", async () => {
    setWorkspace(await api.project(sel.value as ProjectionUpdate)); // tool_3 translate -> word_positions_2
  });
  const ctx = el("label", { class: "small" });
  const cb = el("input", { type: "checkbox" });
  cb.checked = showContextLabels;
  cb.onchange = () => { showContextLabels = cb.checked; render(); };
  ctx.append(cb, document.createTextNode(" label context words"));
  bar.append(el("span", { class: "muted small" }, "projection"), sel, ctx);
  host.append(bar);
  host.append(el("div", { class: "muted small hint" },
    "Drag to select words, shift-drag or shift-click to add, click empty space to clear. Grey words are corpus keywords outside every concept."));

  const W = host.clientWidth || 700;
  const H = Math.max(420, host.clientHeight - 70);
  const m = 28;
  const x = d3.scaleLinear().domain([0, 1]).range([m, W - m]);
  const y = d3.scaleLinear().domain([0, 1]).range([H - m, m]);
  const svg = d3.select(host).append("svg").attr("width", W).attr("height", H).attr("class", "concept-svg");

  const owners = wordOwner();
  const pts = ws.word_positions;
  const xy = (p: WordPosition): [number, number] => [x(p.x), y(p.y)];
  const animate = lastVersion !== -1 && lastVersion !== ws.word_positions_version;
  const startXY = (p: WordPosition): [number, number] => (animate && prevXY.get(p.word)) || xy(p);

  // hulls per concept
  const gHull = svg.append("g");
  for (const n of conceptNodes()) {
    const ps = pts.filter((p) => owners.get(p.word)?.id === n.id).map(xy);
    if (!ps.length) continue;
    const hull = ps.length >= 3 ? d3.polygonHull(ps) : null;
    const c = conceptColor(n.id);
    if (hull) {
      gHull.append("path").attr("d", `M${hull.join("L")}Z`).attr("fill", c).attr("fill-opacity", 0.05)
        .attr("stroke", c).attr("stroke-opacity", 0.18).attr("stroke-linejoin", "round").attr("stroke-width", 10)
        .style("opacity", animate ? 0 : 1).transition().delay(animate ? 700 : 0).style("opacity", 1);
    }
  }

  // brush (P3 human select)
  const brush = d3.brush<unknown>().extent([[0, 0], [W, H]]).on("end", (ev: d3.D3BrushEvent<unknown>) => {
    if (!ev.selection) return;
    const [[x0, y0], [x1, y1]] = ev.selection as [[number, number], [number, number]];
    const inside = pts.filter((p) => { const [px, py] = xy(p); return px >= x0 && px <= x1 && py >= y0 && py <= y1; }).map((p) => p.word);
    const additive = (ev.sourceEvent as MouseEvent | undefined)?.shiftKey;
    state.selected_words = new Set([...(additive ? state.selected_words : []), ...inside]);
    gBrush.call(brush.move, null);
    emit();
  });
  const gBrush = svg.append("g").attr("class", "brush").call(brush);
  gBrush.on("click", () => { if (state.selected_words.size) { state.selected_words = new Set(); emit(); } });

  // target_region_1 (P4)
  const region = state.recommend?.target_region;
  const regionWords = new Set(region?.words ?? []);
  if (region) {
    svg.append("rect").attr("class", "target-region")
      .attr("x", x(region.x0)).attr("y", y(region.y1))
      .attr("width", Math.max(8, x(region.x1) - x(region.x0))).attr("height", Math.max(8, y(region.y0) - y(region.y1)));
  }

  // points + labels
  const scores = ws.descriptor_scores;
  const g = svg.append("g");
  const node = g.selectAll("g.pt").data(pts, (d) => (d as WordPosition).word).join("g")
    .attr("class", (d) => `pt ${owners.has(d.word) ? "concept" : "context"} ${state.selected_words.has(d.word) ? "selected" : ""} ${regionWords.has(d.word) ? "in-region" : ""}`)
    .attr("transform", (d) => `translate(${startXY(d)})`)
    .on("click", (ev: MouseEvent, d) => {
      ev.stopPropagation();
      const sw = state.selected_words;
      if (ev.shiftKey) { if (sw.has(d.word)) sw.delete(d.word); else sw.add(d.word); }
      else state.selected_words = new Set(sw.size === 1 && sw.has(d.word) ? [] : [d.word]);
      emit();
    });
  node.append("circle")
    .attr("r", (d) => owners.has(d.word) ? 3 + 6 * (scores[d.word] ?? 0.3) : 2.5)
    .attr("fill", (d) => conceptColor(owners.get(d.word)?.id));
  node.filter((d) => owners.has(d.word) || showContextLabels || state.selected_words.has(d.word)).append("text")
    .attr("x", 7).attr("y", 3.5).text((d) => d.word);
  node.append("title").text((d) => {
    const o = owners.get(d.word);
    return o ? `${d.word} — ${o.name} (descriptor score ${(scores[d.word] ?? 0).toFixed(2)})` : `${d.word} — not in a concept`;
  });
  if (animate) node.transition().duration(900).attr("transform", (d) => `translate(${xy(d)})`);

  // concept names at the centre of their words
  const gl = svg.append("g").attr("class", "concept-labels");
  for (const n of conceptNodes()) {
    const ps = pts.filter((p) => owners.get(p.word)?.id === n.id).map(xy);
    if (!ps.length) continue;
    const cx = d3.mean(ps, (p) => p[0])!, cy = d3.mean(ps, (p) => p[1])!;
    gl.append("text").attr("x", cx).attr("y", cy - 12).attr("fill", d3.color(conceptColor(n.id))!.darker(1).formatHex())
      .text(n.name).style("opacity", animate ? 0 : 1).transition().delay(animate ? 700 : 0).style("opacity", 1);
  }

  prevXY = new Map(pts.map((p) => [p.word, xy(p)]));
  lastVersion = ws.word_positions_version;
}
