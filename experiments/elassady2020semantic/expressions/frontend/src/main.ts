import "./style.css";
import { api } from "./api";
import { el, setWorkspace, state, subscribe } from "./store";
import { mountSetup } from "./views/setup";
import { mountConceptView, render as renderConceptView } from "./views/conceptView";
import { mountConceptPanel, render as renderConceptPanel } from "./views/conceptPanel";
import { mountTopicView, render as renderTopicView } from "./views/topicView";

const app = document.getElementById("app")!;
const header = el("header");
header.append(el("h1", {}, "System X"), el("span", { class: "muted" }, "concept-guided topic modeling"));
const nav = el("nav");
const tabSetup = el("button", { class: "tab" }, "1 · Build concepts");
const tabWork = el("button", { class: "tab" }, "2 · Explore & refine");
nav.append(tabSetup, tabWork);
header.append(nav);
const busy = el("div", { class: "busy-indicator" });
header.append(busy);
app.append(header);

const setupHost = el("div", { class: "setup-host" });
const work = el("div", { class: "workspace" });
const left = el("aside", { class: "col left" });
const tree = el("div", { class: "panel" }), sel = el("div", { class: "panel" }), rec = el("div", { class: "panel" });
left.append(tree, sel, rec);
const center = el("main", { class: "col center panel" });
const right = el("aside", { class: "col right" });
const topics = el("div", { class: "panel topics" }), docs = el("div", { class: "panel docs" });
right.append(topics, docs);
work.append(left, center, right);
app.append(setupHost, work);

let mode: "setup" | "work" = "setup";
function show(m: "setup" | "work") {
  mode = m;
  setupHost.style.display = m === "setup" ? "" : "none";
  work.style.display = m === "work" ? "" : "none";
  tabSetup.classList.toggle("active", m === "setup");
  tabWork.classList.toggle("active", m === "work");
  tabWork.disabled = !state.workspace;
  if (m === "work") renderAll();
}
tabSetup.onclick = () => show("setup");
tabWork.onclick = () => show("work");

mountSetup(setupHost, () => show("work"));
mountConceptView(center);
mountConceptPanel(tree, sel, rec);
mountTopicView(topics, docs);

function renderAll() {
  busy.textContent = state.busy ?? "";
  busy.classList.toggle("on", !!state.busy);
  tabWork.disabled = !state.workspace;
  if (mode !== "work" || !state.workspace) return;
  renderConceptView();
  renderConceptPanel();
  renderTopicView();
}
subscribe(renderAll);

// resume an existing backend session (e.g. after a page reload)
api.workspace().then((ws) => { setWorkspace(ws); show("work"); }).catch(() => show("setup"));
