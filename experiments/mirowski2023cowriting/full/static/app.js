/* System X frontend. State names follow the design's identifiers (without version suffix). */
"use strict";

const LEVELS = [
  { key: "logline", label: "Log line" },
  { key: "title", label: "Title" },
  { key: "characters", label: "Characters" },
  { key: "plot", label: "Plot" },
  { key: "locations", label: "Locations" },
  { key: "dialogue", label: "Dialogue" },
  { key: "script", label: "Script" },
];
const STORE_KEY = "systemx.session.v1";

function freshState() {
  return {
    view: "logline",
    prompt_set_id: null,
    prompt_prefixes: null,          // prompt_prefixes_1: {title, characters, plot, location, dialogue}
    log_line: "",
    log_line_history: [],           // log_line_1, log_line_2, ... (process 9)
    log_line_used: null,            // the log line the current hierarchy was generated from
    title_prompt: "", title: "",
    title_candidates: [], title_selection: null,         // process 2
    character_prompt: "", characters: [],
    character_suggestions: [], character_suggestion_index: 0,   // process 3 rounds
    plot_prompt: "", plot_continuation_prompt: "", scenes: [],
    location_names: [], location_prompts: [], locations: [], location_selection: 0,
    scene_characters: [], dialogue_prompts: [], dialogues: [], scene_selection: 0,
    dialogue_continuation_prompt: "",
    script: "", script_edited: false,
    stale: {},
  };
}

let state = load();
let PROMPT_SETS = [];
const busy = {};       // level -> true while a model call runs
let busyCount = 0;

// ---------------------------------------------------------------- persistence
function load() {
  try { return Object.assign(freshState(), JSON.parse(localStorage.getItem(STORE_KEY) || "{}")); }
  catch { return freshState(); }
}
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }

// ---------------------------------------------------------------- helpers
const $ = (s) => document.querySelector(s);
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.remove("hidden");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add("hidden"), 7000);
}
async function api(path, body) {
  const res = await fetch(path, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
const levelIndex = (k) => LEVELS.findIndex((l) => l.key === k);
function hasData(k) {
  return { logline: !!state.log_line_used, title: !!state.title, characters: state.characters.length > 0,
    plot: state.scenes.length > 0, locations: state.locations.length > 0,
    dialogue: state.dialogues.length > 0, script: !!state.script }[k];
}
function markDownstreamStale(k) {
  for (const l of LEVELS.slice(levelIndex(k) + 1)) if (hasData(l.key)) state.stale[l.key] = true;
}
function fresh(k) { delete state.stale[k]; markDownstreamStale(k); }

async function withBusy(level, label, fn) {
  busy[level] = true; busyCount++; setStatus(label); render();
  try { await fn(); save(); }
  catch (e) { toast(`${label} failed: ${e.message}`); throw e; }
  finally { busy[level] = false; busyCount--; setStatus(""); render(); }
}
function setStatus(s) { $("#status").textContent = s ? `⏳ ${s}…` : ""; }

// ---------------------------------------------------------------- process 1 steps
async function generateTitle() {
  if (!state.log_line.trim()) { toast("Write a log line first."); throw new Error("no log line"); }
  if (!state.prompt_prefixes) { toast("Choose a prompt set first."); throw new Error("no prompt set"); }
  const ll = state.log_line.trim();
  if (state.log_line_history[state.log_line_history.length - 1] !== ll) state.log_line_history.push(ll);
  await withBusy("title", "Generating title", async () => {
    const r = await api("/api/title", { log_line: ll, prompt_prefixes: state.prompt_prefixes });
    state.log_line_used = ll; delete state.stale.logline;
    state.title_prompt = r.title_prompt; state.title = r.title;
    state.title_candidates = []; state.title_selection = null;
    fresh("title");
  });
}
async function generateCharacters() {
  await withBusy("characters", "Generating characters", async () => {
    const r = await api("/api/characters", { log_line: state.log_line_used, title: state.title, prompt_prefixes: state.prompt_prefixes });
    state.character_prompt = r.character_prompt; state.characters = r.characters;
    state.character_suggestions = [r.characters]; state.character_suggestion_index = 0;
    fresh("characters");
  });
}
async function generatePlot() {   // process 1, and process 4 when characters were edited
  const characters = state.characters.filter((c) => c.name.trim());
  if (!characters.length) { toast("Add at least one named character."); throw new Error("no characters"); }
  await withBusy("plot", "Generating plot outline", async () => {
    const r = await api("/api/plot", { log_line: state.log_line_used, title: state.title, characters, prompt_prefixes: state.prompt_prefixes });
    state.plot_prompt = r.plot_prompt; state.scenes = r.scenes; state.plot_continuation_prompt = "";
    delete state.stale.characters; fresh("plot");
  });
}
async function generateLocations() {
  await withBusy("locations", "Generating location descriptions", async () => {
    const r = await api("/api/locations", { log_line: state.log_line_used, title: state.title, scenes: state.scenes, prompt_prefixes: state.prompt_prefixes });
    state.location_names = r.location_names; state.location_prompts = r.location_prompts;
    state.locations = r.locations; state.location_selection = 0;
    fresh("locations");
  });
}
async function generateDialogues() {
  await withBusy("dialogue", "Generating scene dialogue", async () => {
    const r = await api("/api/dialogues", { log_line: state.log_line_used, title: state.title, characters: state.characters,
      scenes: state.scenes, locations: state.locations, prompt_prefixes: state.prompt_prefixes });
    state.scene_characters = r.scene_characters; state.dialogue_prompts = r.dialogue_prompts;
    state.dialogues = r.dialogues; state.scene_selection = 0;
    fresh("dialogue");
  });
}
async function assembleScript(force) {
  if (state.script_edited && !force && !confirm("Re-assembling replaces your edits to the script. Continue?")) return;
  await withBusy("script", "Assembling script", async () => {
    const r = await api("/api/script", { title: state.title, scenes: state.scenes, locations: state.locations, dialogues: state.dialogues });
    state.script = r.script; state.script_edited = false; delete state.stale.script;
  });
}
async function runAll() {
  try {
    await generateTitle(); if (!state.title) return;
    await generateCharacters(); await generatePlot(); await generateLocations();
    await generateDialogues(); await assembleScript(true);
    state.view = "script"; save(); render();
  } catch { /* toast already shown */ }
}

// ---------------------------------------------------------------- processes 2, 3, 5, 8
async function generateAlternativeTitles() {
  await withBusy("title", "Generating alternative titles", async () => {
    const r = await api("/api/title/alternatives", { title_prompt: state.title_prompt, n: 3 });
    state.title_candidates = r.title_candidates; state.title_selection = null;
  });
}
function useSelectedTitle() {
  const t = state.title_candidates[state.title_selection];
  if (!t) return toast("Choose one of the alternatives first.");
  state.title = t; fresh("title"); save(); render();
}
async function regenerateCharacters() {
  await withBusy("characters", "Regenerating characters", async () => {
    const r = await api("/api/characters/regenerate", { character_prompt: state.character_prompt });
    state.character_suggestions.push(r.characters);
    state.character_suggestion_index = state.character_suggestions.length - 1;
    state.characters = state.character_suggestions[state.character_suggestion_index];
    fresh("characters");
  });
}
function showSuggestion(i) {
  state.character_suggestion_index = i;
  state.characters = state.character_suggestions[i];
  fresh("characters"); save(); render();
}
async function continuePlot() {
  if (!state.scenes.length) return;
  await withBusy("plot", "Continuing plot", async () => {
    const r = await api("/api/plot/continue", { plot_prompt: state.plot_prompt, scenes: state.scenes });
    state.scenes = r.scenes; state.plot_continuation_prompt = r.plot_continuation_prompt;
    fresh("plot");
  });
}
async function continueDialogue() {
  const i = state.scene_selection;
  await withBusy("dialogue", `Continuing dialogue of scene ${i + 1}`, async () => {
    const r = await api("/api/dialogue/continue", { dialogue_prompts: state.dialogue_prompts, dialogues: state.dialogues, dialogue_selection: i });
    state.dialogues = r.dialogues; state.dialogue_continuation_prompt = r.dialogue_continuation_prompt;
    markDownstreamStale("dialogue");
  });
}

// ---------------------------------------------------------------- views
function genButton(label, fn, level, cls) {
  return h("button", { class: cls, disabled: busyCount > 0, onclick: () => fn().catch(() => {}) }, label);
}
function promptBox(title, text) {
  if (!text) return null;
  const texts = Array.isArray(text) ? text : [text];
  return h("details", { class: "prompt" }, h("summary", {}, `${title} (assembled by the tool)`),
    texts.map((t) => h("pre", { class: "mono" }, t)));
}
function staleBanner(k, msg) {
  return state.stale[k] ? h("div", { class: "banner" }, msg || "Something above this level changed since it was generated. Regenerate to bring it up to date, or keep it as is.") : null;
}
function loadingLine(k, msg) { return busy[k] ? h("p", { class: "loading" }, msg) : null; }

function viewLogline() {
  const sets = h("div", { class: "sets" }, PROMPT_SETS.map((s) => h("label", { class: s.id === state.prompt_set_id ? "sel" : "" },
    h("input", { type: "radio", name: "pset", checked: s.id === state.prompt_set_id,
      onchange: () => { state.prompt_set_id = s.id; state.prompt_prefixes = { ...s.prefixes }; if (hasData("title")) state.stale.title = true; save(); render(); } }),
    h("b", {}, s.name), h("small", {}, s.description))));
  const changed = () => !!state.log_line_used && state.log_line.trim() !== state.log_line_used;
  const banner = h("div", { class: "banner" + (changed() ? "" : " hidden") }, "The log line differs from the one the current material was generated from. Regenerate to use the new version.");
  return [
    h("h2", {}, "Log line"),
    h("p", { class: "hint" }, "Describe the story in one or two sentences, and choose a set of few-shot example prompts. Generation then works down the hierarchy: title, characters, plot, locations, dialogue."),
    banner,
    h("textarea", { rows: 3, placeholder: "e.g. A night-shift museum guard discovers that one of the paintings changes every night.",
      value: state.log_line, oninput: (e) => { state.log_line = e.target.value; banner.classList.toggle("hidden", !changed()); save(); } }),
    h("h3", {}, "Few-shot prompt set"), sets,
    h("div", { class: "row" },
      genButton("Generate full script", runAll, "title"),
      genButton("Generate title only →", () => generateTitle().then(() => { state.view = "title"; render(); }), "title", "secondary")),
    state.log_line_history.length ? [h("h3", {}, "Log line versions"),
      h("ol", { class: "versions" }, state.log_line_history.map((v) => h("li", {}, v, " ",
        h("button", { class: "ghost", onclick: () => { state.log_line = v; save(); render(); } }, "restore"))))] : null,
    state.prompt_prefixes ? h("details", { class: "prompt" }, h("summary", {}, "Prompt prefixes of the chosen set"),
      Object.entries(state.prompt_prefixes).map(([k, v]) => [h("b", {}, k), h("pre", { class: "mono" }, v)])) : null,
  ];
}

function viewTitle() {
  if (!state.title && !busy.title) return [h("h2", {}, "Title"), h("p", { class: "empty" }, "No title yet. Start from the log line."), genButton("Generate title", generateTitle, "title")];
  return [
    h("h2", {}, "Title"), staleBanner("title"),
    loadingLine("title", "The model is writing…"),
    h("div", { class: "title-big" }, state.title || "…"),
    h("div", { class: "row" },
      genButton("Generate alternative titles", generateAlternativeTitles, "title", "secondary"),
      genButton("Generate characters →", () => generateCharacters().then(() => { state.view = "characters"; render(); }), "characters")),
    state.title_candidates.length ? [
      h("h3", {}, "Alternatives from the same prompt"),
      h("div", { class: "candidates" }, state.title_candidates.map((t, i) => h("label", {},
        h("input", { type: "radio", name: "tc", checked: state.title_selection === i, onchange: () => { state.title_selection = i; save(); } }), t))),
      h("div", { class: "row" }, h("button", { class: "secondary", onclick: useSelectedTitle }, "Use selected title"))] : null,
    promptBox("Title prompt", state.title_prompt),
  ];
}

function viewCharacters() {
  if (!state.characters.length && !busy.characters) return [h("h2", {}, "Characters"), h("p", { class: "empty" }, "No characters yet."),
    state.title ? genButton("Generate characters", generateCharacters, "characters") : null];
  const n = state.character_suggestions.length, idx = state.character_suggestion_index;
  const touch = () => { markDownstreamStale("characters"); save(); renderRail(); };
  return [
    h("h2", {}, "Characters"), staleBanner("characters"),
    h("p", { class: "hint" }, "Edit, remove or add characters. The plot is generated from the list as it stands."),
    h("div", { class: "row" },
      genButton("Regenerate characters", regenerateCharacters, "characters", "secondary"),
      n > 1 ? [h("button", { class: "ghost", disabled: idx === 0, onclick: () => showSuggestion(idx - 1) }, "‹"),
        h("span", {}, `Suggestion ${idx + 1} of ${n}`),
        h("button", { class: "ghost", disabled: idx === n - 1, onclick: () => showSuggestion(idx + 1) }, "›")] : null),
    loadingLine("characters", "The model is writing characters…"),
    state.characters.map((c, i) => h("div", { class: "card" },
      h("div", { class: "head" },
        h("input", { value: c.name, placeholder: "Name", oninput: (e) => { c.name = e.target.value; touch(); } }),
        h("button", { class: "danger", title: "Remove character", onclick: () => { state.characters.splice(i, 1); touch(); render(); } }, "✕")),
      h("textarea", { rows: 2, value: c.description, placeholder: "Description", oninput: (e) => { c.description = e.target.value; touch(); } }))),
    h("div", { class: "row" },
      h("button", { class: "ghost", onclick: () => { state.characters.push({ name: "", description: "" }); touch(); render(); } }, "+ Add character"),
      genButton("Generate plot from these characters →", () => generatePlot().then(() => { state.view = "plot"; render(); }), "plot")),
    promptBox("Character prompt", state.character_prompt),
  ];
}

function viewPlot() {
  if (!state.scenes.length && !busy.plot) return [h("h2", {}, "Plot outline"), h("p", { class: "empty" }, "No plot yet."),
    state.characters.length ? genButton("Generate plot", generatePlot, "plot") : null];
  const touch = () => { markDownstreamStale("plot"); save(); renderRail(); };
  return [
    h("h2", {}, "Plot outline"), staleBanner("plot"),
    h("p", { class: "hint" }, "Rewrite or remove scenes, then ask the model to continue the outline from where it ends."),
    loadingLine("plot", "The model is writing the outline…"),
    state.scenes.map((s, i) => h("div", { class: "card" },
      h("div", { class: "head" }, h("b", {}, `Scene ${i + 1}`),
        h("input", { value: s.place, placeholder: "Place", oninput: (e) => { s.place = e.target.value; touch(); } }),
        h("input", { value: s.plot_element, placeholder: "Plot element", style: "max-width:200px", oninput: (e) => { s.plot_element = e.target.value; touch(); } }),
        h("button", { class: "danger", title: "Remove scene", onclick: () => { state.scenes.splice(i, 1); touch(); render(); } }, "✕")),
      h("textarea", { rows: 2, value: s.beat, placeholder: "Beat", oninput: (e) => { s.beat = e.target.value; touch(); } }))),
    h("div", { class: "row" },
      h("button", { class: "ghost", onclick: () => { state.scenes.push({ place: "", plot_element: "", beat: "" }); touch(); render(); } }, "+ Add scene"),
      genButton("Continue plot", continuePlot, "plot", "secondary"),
      genButton("Generate locations →", () => generateLocations().then(() => { state.view = "locations"; render(); }), "locations")),
    promptBox("Plot prompt", state.plot_prompt),
    promptBox("Last plot continuation prompt", state.plot_continuation_prompt),
  ];
}

function viewLocations() {
  if (!state.locations.length && !busy.locations) return [h("h2", {}, "Locations"), h("p", { class: "empty" }, "No locations yet."),
    state.scenes.length ? genButton("Generate locations", generateLocations, "locations") : null];
  const sel = Math.min(state.location_selection, state.locations.length - 1);
  const loc = state.locations[sel];
  return [
    h("h2", {}, "Locations"), staleBanner("locations"),
    h("p", { class: "hint" }, "Choose a location to revise its description. Dialogue is generated with these descriptions."),
    loadingLine("locations", "The model is describing each place…"),
    h("div", { class: "grid2" },
      h("div", { class: "list" }, state.locations.map((l, i) => h("button", { class: "item" + (i === sel ? " sel" : ""),
        onclick: () => { state.location_selection = i; save(); render(); } }, l.name))),
      loc ? h("div", {}, h("h3", { style: "margin-top:0" }, loc.name),
        h("textarea", { rows: 8, value: loc.description, oninput: (e) => { loc.description = e.target.value; markDownstreamStale("locations"); save(); renderRail(); } }),
        promptBox("Location prompt", state.location_prompts[sel])) : null),
    h("div", { class: "row" }, genButton("Generate dialogue for all scenes →", () => generateDialogues().then(() => { state.view = "dialogue"; render(); }), "dialogue")),
  ];
}

function viewDialogue() {
  if (!state.dialogues.length && !busy.dialogue) return [h("h2", {}, "Dialogue"), h("p", { class: "empty" }, "No dialogue yet."),
    state.locations.length ? genButton("Generate dialogue", generateDialogues, "dialogue") : null];
  const sel = Math.min(state.scene_selection, state.dialogues.length - 1);
  const scene = state.scenes[sel] || {};
  const cast = (state.scene_characters.find((x) => x.scene_index === sel) || {}).characters || [];
  return [
    h("h2", {}, "Scene dialogue"), staleBanner("dialogue"),
    h("p", { class: "hint" }, "Choose a scene to rewrite or cut its dialogue, or ask the model to continue it."),
    loadingLine("dialogue", "The model is writing dialogue…"),
    h("div", { class: "grid2" },
      h("div", { class: "list" }, state.dialogues.map((_, i) => h("button", { class: "item" + (i === sel ? " sel" : ""),
        onclick: () => { state.scene_selection = i; save(); render(); } },
        `Scene ${i + 1}`, h("small", {}, (state.scenes[i] || {}).place || "")))),
      h("div", {},
        h("div", {}, h("b", {}, scene.place || ""), " — ", h("i", {}, scene.plot_element || "")),
        h("p", { class: "hint", style: "margin:4px 0" }, scene.beat || ""),
        h("div", { class: "chips" }, cast.length ? cast.map((c) => h("span", { class: "chip" }, c)) : h("span", { class: "chip" }, "no matched characters")),
        h("textarea", { class: "mono", rows: 22, value: state.dialogues[sel] || "",
          oninput: (e) => { state.dialogues[sel] = e.target.value; markDownstreamStale("dialogue"); save(); renderRail(); } }),
        h("div", { class: "row" },
          genButton("Continue dialogue", continueDialogue, "dialogue", "secondary"),
          genButton("Assemble script →", () => assembleScript().then(() => { state.view = "script"; render(); }), "script")),
        promptBox("Dialogue prompt for this scene", state.dialogue_prompts[sel]))),
  ];
}

function viewScript() {
  if (!state.script && !busy.script) return [h("h2", {}, "Script"), h("p", { class: "empty" }, "No script yet."),
    state.dialogues.length ? genButton("Assemble script", assembleScript, "script") : null];
  return [
    h("h2", {}, "Script"), staleBanner("script", "Parts of the hierarchy changed after the script was assembled. Re-assemble to include them (this replaces manual edits)."),
    h("p", { class: "hint" }, "Edit and format the finished script directly. " + (state.script_edited ? "You have edited this script." : "")),
    h("div", { class: "row" },
      genButton("Re-assemble from parts", () => assembleScript(false), "script", "secondary"),
      h("button", { class: "secondary", onclick: download }, "Download .txt"),
      h("button", { class: "ghost", onclick: () => { state.view = "logline"; render(); } }, "Revise the log line…")),
    h("textarea", { class: "mono", rows: 36, value: state.script,
      oninput: (e) => { state.script = e.target.value; state.script_edited = true; save(); } }),
  ];
}
function download() {
  const blob = new Blob([state.script], { type: "text/plain" });
  const a = h("a", { href: URL.createObjectURL(blob), download: `${(state.title || "script").replace(/[^\w-]+/g, "_")}.txt` });
  a.click(); URL.revokeObjectURL(a.href);
}

const VIEWS = { logline: viewLogline, title: viewTitle, characters: viewCharacters, plot: viewPlot, locations: viewLocations, dialogue: viewDialogue, script: viewScript };

function renderRail() {
  const rail = $("#rail"); rail.replaceChildren();
  LEVELS.forEach((l, i) => {
    const cls = ["lvl", state.view === l.key && "active", busy[l.key] && "busy", !busy[l.key] && state.stale[l.key] && "stale",
      !busy[l.key] && !state.stale[l.key] && hasData(l.key) && "done"].filter(Boolean).join(" ");
    rail.append(h("button", { class: cls, onclick: () => { state.view = l.key; save(); render(); } },
      h("span", { class: "num" }, i + 1), l.label, state.stale[l.key] ? h("span", { class: "tag" }, "stale") : null));
  });
}
function render() {
  renderRail();
  const main = $("#main"); main.replaceChildren(...[VIEWS[state.view]()].flat(Infinity).filter(Boolean));
}

$("#btn-reset").addEventListener("click", () => {
  if (busyCount || !confirm("Start a new session? This clears everything.")) return;
  const keep = { prompt_set_id: state.prompt_set_id, prompt_prefixes: state.prompt_prefixes };
  state = Object.assign(freshState(), keep); save(); render();
});

api("/api/prompt_sets").then((r) => {
  PROMPT_SETS = r.prompt_sets;
  if (!state.prompt_set_id && PROMPT_SETS[0]) { state.prompt_set_id = PROMPT_SETS[0].id; state.prompt_prefixes = { ...PROMPT_SETS[0].prefixes }; }
  render();
}).catch((e) => { toast(`Could not reach the server: ${e.message}`); render(); });
