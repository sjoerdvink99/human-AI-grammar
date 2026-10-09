// topic_view: tool_4 translate (topic_hierarchy -> visual); P2 human select topic / document;
// P6 human specify topic_update -> tool_4 modify + model_2 train.
import { api } from "../api";
import { conceptColor, el, emit, setWorkspace, state, withBusy } from "../store";
import type { TopicNode, TopicUpdate } from "../types";

let topicHost: HTMLElement, docHost: HTMLElement;

export function mountTopicView(topics: HTMLElement, docs: HTMLElement) {
  topicHost = topics; docHost = docs;
}

export function render() {
  if (!state.workspace) return;
  renderTopics();
  renderDocuments();
}

async function selectTopic(id: string) {
  state.selected_topic = id; // selected_topic_1
  state.selected_document = null;
  await withBusy("Finding documents…", async () => {
    const r = await api.topicDocuments(id); // tool_4 select
    state.topic_documents = r.topic_documents;
    state.topic_documents_total = r.total;
  });
}

async function selectDocument(docId: number) {
  await withBusy("Opening document…", async () => {
    state.selected_document = await api.document(docId, state.selected_topic); // tool_4 extract
  });
}

async function retrain(update: TopicUpdate) {
  const label = { sync: "Retraining with the current concepts…", strengthen: "Retraining with stronger guidance…", loosen: "Retraining with weaker guidance…" }[update];
  await withBusy(label, async () => {
    const ws = await api.retrain(update);
    setWorkspace(ws);
    if (state.selected_topic) {
      const exists = findTopic(ws.topic_hierarchy, state.selected_topic);
      if (exists) await selectTopic(state.selected_topic);
      else { state.selected_topic = null; state.topic_documents = []; state.selected_document = null; emit(); }
    }
  });
}

function findTopic(n: TopicNode, id: string): TopicNode | null {
  if (n.id === id) return n;
  for (const c of n.children) { const f = findTopic(c, id); if (f) return f; }
  return null;
}

function renderTopics() {
  const ws = state.workspace!;
  topicHost.innerHTML = "";
  const head = el("div", { class: "panel-head" });
  head.append(el("h3", {}, "Topics"));
  head.append(el("span", { class: "muted small" }, `model v${ws.topic_version} · guidance ${ws.guidance.toFixed(2)}`));
  topicHost.append(head);

  // P6 controls
  const ctl = el("div", { class: "row retrain" });
  const disabled = !!state.busy;
  const sync = el("button", { class: ws.concepts_changed_since_training ? "primary" : "" }, "Retrain with current concepts");
  const up = el("button", { title: "Pull topics closer to their concept words" }, "Stronger guidance");
  const down = el("button", { title: "Let the data shape the topics more" }, "Weaker guidance");
  sync.disabled = up.disabled = down.disabled = disabled;
  up.disabled ||= ws.guidance >= 0.9;
  down.disabled ||= ws.guidance <= 0;
  sync.onclick = () => retrain("sync");
  up.onclick = () => retrain("strengthen");
  down.onclick = () => retrain("loosen");
  ctl.append(sync, up, down);
  topicHost.append(ctl);
  if (ws.concepts_changed_since_training) {
    topicHost.append(el("div", { class: "banner warn small" }, "Concepts changed since the topics were trained."));
  }

  const prev = ws.previous_topic_counts;
  const total = ws.topic_hierarchy.doc_count;
  const list = el("div", { class: "topic-list" });
  const row = (t: TopicNode, depth: number) => {
    const r = el("div", { class: `topic-row ${state.selected_topic === t.id ? "selected" : ""}` });
    r.style.paddingLeft = `${6 + depth * 14}px`;
    const top = el("div", { class: "topic-top" });
    const sw = el("span", { class: "swatch" });
    sw.style.background = t.concept_id ? conceptColor(t.concept_id) : "#ccc";
    top.append(sw, el("span", { class: "topic-name" }, t.name));
    const cnt = el("span", { class: "muted small" }, `${t.doc_count}`);
    top.append(cnt);
    if (prev && prev[t.id] !== undefined && prev[t.id] !== t.doc_count) {
      const d = t.doc_count - prev[t.id];
      top.append(el("span", { class: `delta ${d > 0 ? "up" : "down"}`, title: "change since the previous model version" }, `${d > 0 ? "+" : ""}${d}`));
    } else if (prev && prev[t.id] === undefined && t.id !== "t_root") {
      top.append(el("span", { class: "delta up" }, "new"));
    }
    r.append(top);
    const barWrap = el("div", { class: "share" });
    const bar = el("div", { class: "share-bar" });
    bar.style.width = `${(t.doc_count / total) * 100}%`;
    bar.style.background = t.concept_id ? conceptColor(t.concept_id) : "#bbb";
    barWrap.append(bar);
    r.append(barWrap);
    r.append(el("div", { class: "topic-words small" }, t.top_words.slice(0, 7).map((w) => w.word).join(" · ")));
    r.onclick = () => selectTopic(t.id); // P2 human select
    list.append(r);
    t.children.forEach((c) => row(c, depth + 1));
  };
  ws.topic_hierarchy.children.forEach((c) => row(c, 0));
  topicHost.append(list);
}

function renderDocuments() {
  docHost.innerHTML = "";
  const head = el("div", { class: "panel-head" });
  docHost.append(head);
  const ws = state.workspace!;
  if (!state.selected_topic) {
    head.append(el("h3", {}, "Documents"));
    docHost.append(el("p", { class: "muted small" }, "Select a topic to see its documents."));
    return;
  }
  const topic = findTopic(ws.topic_hierarchy, state.selected_topic);
  head.append(el("h3", {}, `Documents · ${topic?.name ?? ""}`));
  head.append(el("span", { class: "muted small" }, `${state.topic_documents.length} of ${state.topic_documents_total}`));

  const d = state.selected_document;
  if (d) {
    const back = el("button", { class: "ghost small" }, "← back to list");
    back.onclick = () => { state.selected_document = null; emit(); };
    docHost.append(back);
    const kw = el("div", { class: "doc-keywords" });
    kw.append(el("span", { class: "muted small" }, "Document keywords: "));
    for (const k of d.document_keywords) {
      const chip = el("span", { class: "chip", title: `TF-IDF ${k.score}` }, k.word);
      const cid = d.concept_words[k.word];
      if (cid) chip.style.borderColor = conceptColor(cid);
      kw.append(chip);
    }
    docHost.append(kw);
    if (d.document.label) docHost.append(el("div", { class: "muted small" }, `source category: ${d.document.label}`));
    docHost.append(highlight(d.document.text, new Set(d.topic_words), d.concept_words));
    return;
  }
  const list = el("div", { class: "doc-list" });
  for (const doc of state.topic_documents) {
    const item = el("div", { class: "doc-item" });
    const w = el("span", { class: "doc-weight", title: `topic weight ${doc.weight}` });
    const b = el("span");
    b.style.width = `${doc.weight * 100}%`;
    w.append(b);
    item.append(w, el("span", { class: "small" }, doc.snippet + "…"));
    item.onclick = () => selectDocument(doc.id); // P2 human select
    list.append(item);
  }
  docHost.append(list);
}

function highlight(text: string, topicWords: Set<string>, conceptWords: Record<string, string>): HTMLElement {
  const div = el("div", { class: "doc-text" });
  for (const part of text.split(/(\b[A-Za-z]+\b)/)) {
    const lw = part.toLowerCase();
    if (/^[A-Za-z]+$/.test(part) && (topicWords.has(lw) || conceptWords[lw])) {
      const span = el("mark", {}, part);
      if (conceptWords[lw]) span.style.background = conceptColor(conceptWords[lw]) + "55";
      if (topicWords.has(lw)) span.classList.add("topic-word");
      div.append(span);
    } else div.append(document.createTextNode(part));
  }
  return div;
}
