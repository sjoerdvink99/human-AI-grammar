// Left column: concept hierarchy outline (part of concept_view), P3 selection panel
// (human specify edit_action -> tool_4 modify), P4 recommendation panel.
import { api } from "../api";
import { conceptColor, conceptNodes, el, emit, setWorkspace, state, withBusy, wordOwner } from "../store";
import type { AcceptedAction, ConceptNode, EditAction, Recommendation } from "../types";

let treeHost: HTMLElement, selHost: HTMLElement, recHost: HTMLElement;
const collapsed = new Set<string>();

export function mountConceptPanel(tree: HTMLElement, sel: HTMLElement, rec: HTMLElement) {
  treeHost = tree; selHost = sel; recHost = rec;
}

export function render() {
  if (!state.workspace) return;
  renderTree();
  renderSelection();
  renderRecommendations();
}

// ---- concept hierarchy outline ---------------------------------------------------------
function renderTree() {
  const ws = state.workspace!;
  treeHost.innerHTML = "";
  const head = el("div", { class: "panel-head" });
  head.append(el("h3", {}, "Concept hierarchy"));
  const undo = el("button", { class: "ghost small", title: "Undo the last concept edit" }, `Undo (${ws.concept_history_depth})`);
  undo.disabled = ws.concept_history_depth === 0 || !!state.busy;
  undo.onclick = () => withBusy("Undoing…", async () => { setWorkspace(await api.undo()); refreshRecommendationsIfOpen(); });
  head.append(undo);
  treeHost.append(head);

  const ul = el("ul", { class: "tree" });
  const rec = (n: ConceptNode, parent: HTMLElement) => {
    const li = el("li");
    const row = el("div", { class: "tree-row" });
    const sw = el("span", { class: "swatch" });
    sw.style.background = n.words.length ? conceptColor(n.id) : "transparent";
    sw.style.borderColor = conceptColor(n.id);
    const hasKids = n.children.length > 0;
    const tog = el("span", { class: "toggle" }, hasKids ? (collapsed.has(n.id) ? "▸" : "▾") : "");
    tog.onclick = () => { if (collapsed.has(n.id)) collapsed.delete(n.id); else collapsed.add(n.id); renderTree(); };
    const name = el("span", { class: "tree-name" }, n.name);
    const count = el("span", { class: "muted small" }, n.words.length ? `${n.words.length}` : "");
    row.append(tog, sw, name, count);
    row.title = n.words.map((w) => w.word).join(", ") || n.description;
    // human select: clicking a concept selects its words on the map
    row.onclick = (e) => {
      if (e.target === tog) return;
      const words = n.words.map((w) => w.word);
      state.selected_words = new Set([...(e.shiftKey ? state.selected_words : []), ...words]);
      emit();
    };
    li.append(row);
    if (n.words.length) {
      const words = el("div", { class: "tree-words small" }, n.words.slice(0, 8).map((w) => w.word).join(", ") + (n.words.length > 8 ? " …" : ""));
      li.append(words);
    }
    if (hasKids && !collapsed.has(n.id)) {
      const sub = el("ul");
      n.children.forEach((c) => rec(c, sub));
      li.append(sub);
    }
    parent.append(li);
  };
  ws.concept_hierarchy.children.forEach((c) => rec(c, ul));
  treeHost.append(ul);
}

// ---- P3: selected_words + edit_action --------------------------------------------------
async function edit(action: EditAction, target?: string | null, name?: string | null) {
  const words = [...state.selected_words];
  await withBusy("Updating the concept hierarchy…", async () => {
    setWorkspace(await api.edit(words, action, target, name)); // tool_4 modify
    state.selected_words = new Set();
    emit();
    refreshRecommendationsIfOpen();
  });
}

function renderSelection() {
  selHost.innerHTML = "";
  const words = [...state.selected_words];
  const head = el("div", { class: "panel-head" });
  head.append(el("h3", {}, `Selected words (${words.length})`));
  selHost.append(head);
  if (!words.length) {
    selHost.append(el("p", { class: "muted small" }, "Select words on the map or click a concept to edit them."));
    return;
  }
  const owners = wordOwner();
  const chips = el("div", { class: "sel-words" });
  for (const w of words) {
    const c = el("span", { class: "chip" }, w);
    c.style.borderColor = conceptColor(owners.get(w)?.id);
    chips.append(c);
  }
  selHost.append(chips);

  const nodes = conceptNodes();
  const disabled = !!state.busy;

  // assign to concept
  const r1 = el("div", { class: "row" });
  const target = el("select");
  for (const n of nodes) target.append(new Option(n.name, n.id));
  const assign = el("button", {}, "Move to");
  assign.disabled = disabled;
  assign.onclick = () => edit("assign", target.value);
  r1.append(assign, target);

  // new concept / sub-concept
  const r2 = el("div", { class: "row" });
  const nm = el("input", { placeholder: "name for new concept" });
  const nc = el("button", {}, "New concept");
  nc.disabled = disabled;
  nc.onclick = () => edit("new_concept", null, nm.value.trim() || null);
  const owning = [...new Set(words.map((w) => owners.get(w)?.id).filter(Boolean))] as string[];
  const ns = el("button", { title: "Create a child concept under the concept that currently owns these words" }, "New sub-concept");
  ns.disabled = disabled || owning.length !== 1;
  ns.onclick = () => edit("new_subconcept", owning[0], nm.value.trim() || null);
  r2.append(nm, nc, ns);

  // remove
  const r3 = el("div", { class: "row" });
  const rm = el("button", { class: "danger" }, "Remove from concepts");
  rm.disabled = disabled || !words.some((w) => owners.has(w));
  rm.onclick = () => edit("remove");
  const clr = el("button", { class: "ghost" }, "Clear selection");
  clr.onclick = () => { state.selected_words = new Set(); emit(); };
  r3.append(rm, clr);
  selHost.append(r1, r2, r3);
}

// ---- P4: quality_scores, recommendation, accepted_action ------------------------------
let recOpen = false;

function refreshRecommendationsIfOpen() {
  if (recOpen) void getRecommendations();
}

async function getRecommendations() {
  await withBusy("Evaluating concept quality…", async () => {
    state.recommend = await api.recommend(); // tool_5 evaluate, assign, select
    recOpen = true;
  });
}

async function decide(rec: Recommendation, action: AcceptedAction) {
  await withBusy(action === "accept" ? "Applying recommendation…" : "Skipping…", async () => {
    const out = await api.decide(rec.id, action); // human select -> tool_4 modify -> back to tool_5 evaluate
    state.recommend = { quality_scores: out.quality_scores, recommendations: out.recommendations, recommendation: out.recommendation, target_region: out.target_region };
    setWorkspace(out.workspace);
  });
}

const REC_LABEL: Record<Recommendation["type"], string> = {
  merge: "Merge concepts", split: "Split concept", move_word: "Move word", remove_word: "Remove word",
  remove_concept: "Remove concept", add_word: "Add word",
};

function renderRecommendations() {
  recHost.innerHTML = "";
  const head = el("div", { class: "panel-head" });
  head.append(el("h3", {}, "Recommendations"));
  const btn = el("button", { class: "small" }, recOpen ? "Re-evaluate" : "Get recommendations");
  btn.disabled = !!state.busy;
  btn.onclick = getRecommendations;
  head.append(btn);
  if (recOpen) {
    const close = el("button", { class: "ghost small" }, "Hide");
    close.onclick = () => { recOpen = false; state.recommend = null; emit(); };
    head.append(close);
  }
  recHost.append(head);
  const r = state.recommend;
  if (!r) {
    recHost.append(el("p", { class: "muted small" }, "Scores each concept and suggests one improvement at a time."));
    return;
  }
  const names = new Map(conceptNodes().map((n) => [n.id, n.name]));
  const rec = r.recommendation;
  if (rec) {
    const card = el("div", { class: "rec-card" });
    card.append(el("div", { class: "rec-type" }, `${REC_LABEL[rec.type]} · priority ${rec.priority.toFixed(2)}`));
    card.append(el("div", {}, rec.reason));
    const detail = rec.type === "split" ? `New concept “${rec.new_name}”: ${rec.words.join(", ")}`
      : rec.words.length && rec.type !== "remove_concept" ? `Words: ${rec.words.join(", ")}` : rec.concepts.map((c) => names.get(c) ?? c).join(" + ");
    card.append(el("div", { class: "muted small" }, detail));
    card.append(el("div", { class: "muted small" }, r.target_region ? "Highlighted on the map (dashed box)." : ""));
    const row = el("div", { class: "row" });
    const acc = el("button", { class: "primary" }, "Accept");
    const rej = el("button", {}, "Reject");
    acc.disabled = rej.disabled = !!state.busy;
    acc.onclick = () => decide(rec, "accept");
    rej.onclick = () => decide(rec, "reject");
    row.append(acc, rej, el("span", { class: "muted small" }, `${r.recommendations.length - 1} more open`));
    card.append(row);
    recHost.append(card);
  } else {
    recHost.append(el("p", { class: "muted small" }, "No open recommendations — the concepts look consistent."));
  }

  // quality_scores table
  const t = el("table", { class: "quality" });
  const hr = el("tr");
  for (const h of ["Concept", "Coh.", "Dist.", "Align", "Docs"]) hr.append(el("th", {}, h));
  t.append(hr);
  for (const q of r.quality_scores) {
    const tr = el("tr");
    const nameTd = el("td");
    const sw = el("span", { class: "swatch" });
    sw.style.background = conceptColor(q.concept_id);
    nameTd.append(sw, document.createTextNode(q.name));
    tr.append(nameTd);
    for (const v of [q.coherence, q.distinctiveness, q.topic_alignment]) {
      const td = el("td", { class: "bar-cell", title: v.toFixed(3) });
      const b = el("span", { class: "minibar" });
      b.style.width = `${Math.max(0, Math.min(1, v)) * 100}%`;
      td.append(b);
      tr.append(td);
    }
    tr.append(el("td", { class: "small" }, `${(q.doc_share * 100).toFixed(1)}%`));
    t.append(tr);
  }
  recHost.append(t);
}
