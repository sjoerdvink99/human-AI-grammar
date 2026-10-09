// System X front end. Renders the representations held by the backend and
// exposes the human steps (select, modify) and triggers for model/tool steps.
"use strict";

let S = {};            // representations: {id: {version, value}}, plus S.images
let FRAMINGS = {};
let tab = "script";
const busy = {};       // step -> message
const drafts = {};     // in-progress human edits: premise, script, vd
let scriptMode = "review"; // review (highlighted) | edit
let viewScriptVersion = null; // null = latest

const COLORS = ["#ffe08a", "#a8e6cf", "#ffc3a0", "#b5d8ff", "#e2c2ff", "#c8f08f", "#ffb3c6", "#9ff0f0"];
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const val = (id) => S[id] && S[id].value;
const ver = (id) => (S[id] ? S[id].version : 0);

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  if (j.state) S = j.state;
  if (j.framings) FRAMINGS = j.framings;
  return j;
}

async function step(key, msg, fn) {
  busy[key] = msg; hideError(); render();
  try { await fn(); } catch (e) { showError(e.message); }
  finally { delete busy[key]; render(); }
}

function showError(m) { const e = $("#error"); e.textContent = m; e.classList.remove("hidden"); }
function hideError() { $("#error").classList.add("hidden"); }
const spinner = (key) => (busy[key] ? `<div class="busy"><span class="spin"></span>${esc(busy[key])}</div>` : "");
const anyBusy = () => Object.keys(busy).length > 0;

// ------------------------------------------------------------------ tabs
document.querySelectorAll("#tabs button").forEach((b) =>
  b.addEventListener("click", () => { if (!b.disabled) { tab = b.dataset.tab; render(); } }));
$("#reset").addEventListener("click", async () => {
  if (!confirm("Start a new project? The current one will be cleared.")) return;
  for (const k in drafts) delete drafts[k];
  await api("POST", "/api/reset"); tab = "script"; render();
});

function render() {
  document.querySelectorAll("#tabs button").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === tab);
    b.disabled = (b.dataset.tab === "board" && !val("script")) ||
                 (b.dataset.tab === "storyboard" && !val("visual_details"));
  });
  const v = $("#view");
  // keep focus and caret in the field being edited across re-renders
  const a = document.activeElement, focusKey = a && (a.dataset?.p ? `[data-p="${a.dataset.p}"]` : a.dataset?.v ? `[data-v="${a.dataset.v}"]` : a.id ? "#" + a.id : null);
  const caret = a && "selectionStart" in a ? [a.selectionStart, a.selectionEnd] : null;
  if (tab === "script") v.innerHTML = renderScriptTab();
  else if (tab === "board") v.innerHTML = renderBoardTab();
  else v.innerHTML = renderStoryboardTab();
  bind();
  if (focusKey && (a.tagName === "TEXTAREA" || a.tagName === "INPUT")) {
    const n = document.querySelector(focusKey);
    if (n) { n.focus(); if (caret) try { n.setSelectionRange(caret[0], caret[1]); } catch (_) {} }
  }
}

// ============================================================ Process 1
function renderScriptTab() {
  const article = val("article");
  if (!article) {
    return `<section class="card narrow">
      <h2>Start from a news article</h2>
      <p class="hint">Paste the full text of the article. The assistant extracts its people, activities, locations and key facts.</p>
      <textarea id="article-input" rows="16" placeholder="Paste the news article here…"></textarea>
      <div class="row"><button id="submit-article" ${anyBusy() ? "disabled" : ""}>Extract information</button>${spinner("extract")}</div>
    </section>`;
  }
  return `<div class="cols">
    <aside class="col-left">
      <section class="card"><h3>Article</h3><div class="article">${esc(article)}</div></section>
      ${renderNewsInformation()}
    </aside>
    <div class="col-main">
      ${renderFraming()}
      ${renderPremise()}
      ${renderScript()}
    </div>
  </div>`;
}

function renderNewsInformation() {
  const n = val("news_information");
  if (!n) return `<section class="card">${spinner("extract") || "<p class='hint'>No information extracted.</p>"}</section>`;
  return `<section class="card"><h3>Extracted information <span class="tag">news_information_${ver("news_information")}</span></h3>
    <p><b>${esc(n.headline)}</b></p>
    <h4>People</h4><ul>${n.people.map((p) => `<li><b>${esc(p.name)}</b> — ${esc(p.role)}</li>`).join("")}</ul>
    <h4>Activities</h4><ul>${n.activities.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>
    <h4>Locations</h4><div class="chips">${n.locations.map((l) => `<span class="chip">${esc(l)}</span>`).join("")}</div>
    <h4>Key information</h4><ul>${n.key_information.map((k) => `<li>${esc(k)}</li>`).join("")}</ul>
    <div class="row"><button class="ghost small" id="regen-news" ${anyBusy() ? "disabled" : ""}>Re-extract</button>${spinner("extract")}</div>
  </section>`;
}

function renderFraming() {
  const f = val("framing");
  return `<section class="card"><h3>1. Choose a narrative framing</h3>
    <div class="framings">${Object.entries(FRAMINGS).map(([k, label]) => {
      const [title, desc] = label.split(" — ");
      return `<button class="framing ${f === k ? "selected" : ""}" data-framing="${k}" ${anyBusy() ? "disabled" : ""}>
        <b>${esc(title)}</b><span>${esc(desc || "")}</span></button>`;
    }).join("")}</div>
    <p class="hint">Choosing a framing asks the assistant to suggest characters, plot, setting and key information.</p>
    ${spinner("premise")}
  </section>`;
}

function renderPremise() {
  const p = drafts.premise || val("premise");
  if (!p) return "";
  const edited = !!drafts.premise;
  return `<section class="card"><h3>2. Review and edit the premise <span class="tag">premise_${ver("premise")}${edited ? " (unsaved edits)" : ""}</span></h3>
    <h4>Characters</h4>
    <div id="premise-chars">${p.characters.map((c, i) => `<div class="char-row">
        <input data-p="characters.${i}.name" value="${esc(c.name)}" placeholder="Name">
        <textarea data-p="characters.${i}.description" rows="2" placeholder="Who they are">${esc(c.description)}</textarea>
        <button class="ghost small" data-del-char="${i}" title="Remove">✕</button></div>`).join("")}</div>
    <button class="ghost small" id="add-char">+ Character</button>
    <h4>Plot</h4><textarea data-p="plot" rows="4">${esc(p.plot)}</textarea>
    <h4>Setting</h4><textarea data-p="setting" rows="2">${esc(p.setting)}</textarea>
    <h4>Key information to convey</h4>
    <div>${p.key_information.map((k, i) => `<div class="info-row"><span class="swatch" style="background:${COLORS[i % COLORS.length]}"></span>
        <input data-p="key_information.${i}" value="${esc(k)}"><button class="ghost small" data-del-info="${i}" title="Remove">✕</button></div>`).join("")}</div>
    <button class="ghost small" id="add-info">+ Information point</button>
    <div class="row">
      <button id="generate-script" ${anyBusy() ? "disabled" : ""}>${val("script") ? "Save premise & write a new script" : "Save premise & write script"}</button>
      ${edited ? `<button class="ghost" id="discard-premise">Discard edits</button>` : ""}
      ${spinner("script")}
    </div>
  </section>`;
}

function renderScript() {
  const latest = val("script");
  if (!latest) return "";
  const versions = ver("script");
  const premise = val("premise");
  const h = val("highlighted_script");
  const viewing = viewScriptVersion && viewScriptVersion !== versions;
  let body;
  if (viewing) {
    body = `<p class="hint">Viewing earlier version script_${viewScriptVersion} (read-only).</p>
      <pre class="script">${esc((S.__script_versions || [])[viewScriptVersion - 1] ?? "")}</pre>`;
  } else if (scriptMode === "edit") {
    body = `<textarea id="script-edit" class="script" rows="22">${esc(drafts.script ?? latest)}</textarea>
      <div class="row"><button id="save-script" ${anyBusy() ? "disabled" : ""}>Save & re-check highlights</button>
      <button class="ghost" id="cancel-script">Cancel</button>${spinner("match")}</div>`;
  } else {
    const segs = h ? h.segments.map((s) => s.info_index === null ? esc(s.text)
      : `<mark style="background:${COLORS[s.info_index % COLORS.length]}" title="${esc(premise.key_information[s.info_index] || "")}">${esc(s.text)}</mark>`).join("") : esc(latest);
    body = `<pre class="script">${segs}</pre>
      <div class="row"><button id="edit-script" ${anyBusy() ? "disabled" : ""}>Edit script</button>${spinner("match")}</div>`;
  }
  const legend = h ? premise.key_information.map((k, i) => {
    const missing = h.missing.includes(i);
    return `<li class="${missing ? "missing" : ""}"><span class="swatch" style="background:${COLORS[i % COLORS.length]}"></span>${esc(k)}${missing ? ' <em>— not found in script</em>' : ""}</li>`;
  }).join("") : "";
  return `<section class="card"><h3>3. Review the script <span class="tag">script_${versions}</span></h3>
    <details><summary>Script prompt (script_prompt_${ver("script_prompt")})</summary><pre class="prompt">${esc(val("script_prompt"))}</pre></details>
    <div class="row versions">Versions: ${Array.from({ length: versions }, (_, i) => i + 1).map((n) =>
      `<button class="ghost small ${((viewScriptVersion || versions) === n) ? "selected" : ""}" data-script-version="${n}">${n}</button>`).join("")}</div>
    <div class="script-wrap">
      <div class="script-col">${body}</div>
      <aside class="legend"><h4>Information coverage</h4><ul>${legend}</ul>
        <p class="hint">Highlights show passages matched to each information point.</p></aside>
    </div>
    <div class="row"><button id="to-board" ${anyBusy() ? "disabled" : ""}>Next: character board →</button></div>
  </section>`;
}

// ============================================================ Process 2
function imageCard(key, label) {
  const versions = (S.images || {})[key] || [];
  const cur = versions[versions.length - 1];
  const prompts = val("image_prompts") || [];
  const p = prompts.find((x) => x.key === key);
  const stale = cur && p && cur.prompt !== p.prompt;
  return `<div class="img-box">
    ${cur ? `<img src="/images/${cur.file}" alt="${esc(label)}">` : `<div class="img-placeholder">${busy["img:" + key] ? '<span class="spin"></span>generating…' : "no image yet"}</div>`}
    ${cur && busy["img:" + key] ? `<div class="overlay"><span class="spin"></span>regenerating…</div>` : ""}
    ${stale ? `<div class="stale">description changed</div>` : ""}
    <div class="row tight"><button class="ghost small" data-regen-img="${esc(key)}" ${busy["img:" + key] || !p ? "disabled" : ""}>Regenerate</button>
      ${versions.length > 1 ? `<span class="hint">${versions.length} versions</span>` : ""}</div>
    ${versions.length > 1 ? `<div class="thumbs">${versions.slice(0, -1).reverse().map((v) => `<img src="/images/${v.file}" title="earlier version">`).join("")}</div>` : ""}
  </div>`;
}

function renderBoardTab() {
  const vd = drafts.vd || val("visual_details");
  if (!vd) {
    return `<section class="card narrow"><h2>Character board</h2>
      <p class="hint">The assistant suggests character appearances, costumes, props and backgrounds for script_${ver("script")}, then generates images for each.</p>
      <div class="row"><button id="request-board" ${anyBusy() ? "disabled" : ""}>Request character board</button>${spinner("vd")}</div></section>`;
  }
  const edited = !!drafts.vd;
  return `<section class="card"><h2>Character board <span class="tag">visual_details_${ver("visual_details")}${edited ? " (unsaved edits)" : ""}</span></h2>
    <p class="hint">Revise any description, then save to regenerate the images whose description changed.</p>
    <div class="row">
      <button id="save-vd" ${anyBusy() || !edited ? "disabled" : ""}>Save & regenerate changed images</button>
      ${edited ? `<button class="ghost" id="discard-vd">Discard edits</button>` : ""}
      <button class="ghost" id="regen-vd" ${anyBusy() ? "disabled" : ""}>New suggestions</button>
      ${spinner("vd")}
    </div>
    <h3>Characters</h3>
    <div class="board">${vd.characters.map((c, i) => `<div class="board-card">
      ${imageCard("character:" + c.name, c.name)}
      <div class="fields">
        <input class="name" data-v="characters.${i}.name" value="${esc(c.name)}">
        <label>Appearance<textarea data-v="characters.${i}.appearance" rows="3">${esc(c.appearance)}</textarea></label>
        <label>Costume<textarea data-v="characters.${i}.costume" rows="2">${esc(c.costume)}</textarea></label>
        <label>Props<textarea data-v="characters.${i}.props" rows="2">${esc(c.props)}</textarea></label>
      </div></div>`).join("")}</div>
    <h3>Backgrounds</h3>
    <div class="board">${vd.backgrounds.map((b, i) => `<div class="board-card">
      ${imageCard("background:" + b.name, b.name)}
      <div class="fields">
        <input class="name" data-v="backgrounds.${i}.name" value="${esc(b.name)}">
        <label>Description<textarea data-v="backgrounds.${i}.description" rows="5">${esc(b.description)}</textarea></label>
      </div></div>`).join("")}</div>
    <div class="row"><button id="to-storyboard" ${anyBusy() ? "disabled" : ""}>Next: storyboard →</button></div>
  </section>`;
}

// ============================================================ Process 3
function renderStoryboardTab() {
  const shots = val("shot_descriptions");
  const sb = val("storyboard");
  const shotImgs = val("shot_images") || {};
  const head = `<div class="row">
      <button id="request-storyboard" ${anyBusy() ? "disabled" : ""}>${shots ? "Regenerate storyboard" : "Request storyboard"}</button>
      ${sb ? `<button class="ghost" onclick="window.print()">Print / save as PDF</button>` : ""}
      ${spinner("shots")}${spinner("sb")}</div>`;
  if (!shots) {
    return `<section class="card narrow"><h2>Storyboard</h2>
      <p class="hint">The assistant plans expressions, gestures and actions for each dialogue turn and draws a black-and-white illustration per shot.</p>${head}</section>`;
  }
  const panels = (sb ? sb.panels : shots.map((s) => ({ ...s, image: shotImgs[String(s.turn)] })));
  return `<section class="card"><h2>Storyboard ${sb ? `<span class="tag">storyboard_${ver("storyboard")}</span>` : ""}</h2>${head}
    <div class="storyboard">${panels.map((p) => `<div class="panel">
      <div class="panel-img">${p.image ? `<img src="/images/${p.image}" alt="shot ${p.turn}">`
        : `<div class="img-placeholder">${busy["shot:" + p.turn] ? '<span class="spin"></span>drawing…' : "no image"}</div>`}
        <span class="num">${p.turn}</span></div>
      <div class="panel-text"><div class="speaker">${esc(p.speaker)}</div><div class="dialogue">“${esc(p.dialogue)}”</div>
        <div class="shotnotes"><b>${esc(p.shot_type)}</b> · ${esc(p.background)}<br>
        <i>Expression:</i> ${esc(p.expression)}<br><i>Gesture:</i> ${esc(p.gesture)}<br><i>Action:</i> ${esc(p.action)}</div>
        ${!p.image && !busy["shot:" + p.turn] ? `<button class="ghost small" data-shot-img="${p.turn}">Draw</button>` : ""}
      </div></div>`).join("")}</div></section>`;
}

// ------------------------------------------------------------ helpers
function setPath(obj, path, value) {
  const parts = path.split(".");
  let o = obj;
  for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
  o[parts[parts.length - 1]] = value;
}
const clone = (x) => JSON.parse(JSON.stringify(x));

async function pool(items, n, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(n, queue.length) }, async () => {
    while (queue.length) { const it = queue.shift(); await fn(it); }
  }));
}

async function generateImages(keys) {
  await pool(keys, 4, async (key) => {
    busy["img:" + key] = "…"; render();
    try { await api("POST", "/api/image", { key }); } catch (e) { showError(`${key}: ${e.message}`); }
    finally { delete busy["img:" + key]; render(); }
  });
}


// ------------------------------------------------------------ bindings
function bind() {
  const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };

  // P1: article -> [model_1 extract]
  on("#submit-article", "click", () => step("extract", "Extracting people, activities, locations and facts…", () =>
    api("POST", "/api/article", { article: $("#article-input").value })));
  on("#regen-news", "click", () => step("extract", "Re-extracting…", () => api("POST", "/api/news_information/regenerate")));

  // P1: [human select] framing -> [model_1 generate] premise
  document.querySelectorAll("[data-framing]").forEach((b) => b.addEventListener("click", () => {
    delete drafts.premise;
    step("premise", "Suggesting characters, plot, setting and key information…", () =>
      api("POST", "/api/premise", { framing: b.dataset.framing }));
  }));

  // P1: [human modify] premise
  document.querySelectorAll("[data-p]").forEach((el) => el.addEventListener("input", () => {
    if (!drafts.premise) drafts.premise = clone(val("premise"));
    setPath(drafts.premise, el.dataset.p, el.value);
  }));
  const editPremise = (fn) => { drafts.premise = drafts.premise || clone(val("premise")); fn(drafts.premise); render(); };
  on("#add-char", "click", () => editPremise((p) => p.characters.push({ name: "", description: "" })));
  on("#add-info", "click", () => editPremise((p) => p.key_information.push("")));
  document.querySelectorAll("[data-del-char]").forEach((b) => b.addEventListener("click", () => editPremise((p) => p.characters.splice(+b.dataset.delChar, 1))));
  document.querySelectorAll("[data-del-info]").forEach((b) => b.addEventListener("click", () => editPremise((p) => p.key_information.splice(+b.dataset.delInfo, 1))));
  on("#discard-premise", "click", () => { delete drafts.premise; render(); });

  // P1: [tool compose] -> [model_1 generate] script -> [model_2 match] -> [tool translate]
  on("#generate-script", "click", () => step("script", "Writing the script and matching information points…", async () => {
    if (drafts.premise) { await api("PUT", "/api/premise", { premise: drafts.premise }); delete drafts.premise; }
    else if (ver("premise") === 1) { await api("PUT", "/api/premise", { premise: val("premise") }); } // accept as premise_2
    await api("POST", "/api/script");
    scriptMode = "review"; viewScriptVersion = null; delete drafts.script;
  }));

  // P1: [human modify] script -> [model_2 match] -> [tool translate]
  on("#edit-script", "click", () => { scriptMode = "edit"; render(); });
  on("#script-edit", "input", (e) => { drafts.script = e.target.value; });
  on("#cancel-script", "click", () => { scriptMode = "review"; delete drafts.script; render(); });
  on("#save-script", "click", () => step("match", "Saving and matching information points to the script…", async () => {
    await api("PUT", "/api/script", { script: $("#script-edit").value });
    scriptMode = "review"; delete drafts.script; viewScriptVersion = null;
  }));
  document.querySelectorAll("[data-script-version]").forEach((b) => b.addEventListener("click", async () => {
    const n = +b.dataset.scriptVersion;
    viewScriptVersion = n === ver("script") ? null : n; render();
  }));
  on("#to-board", "click", () => { tab = "board"; render(); });

  // P2: request character board -> [model_1 generate] -> [tool compose] -> [model_3 generate]*
  const requestBoard = () => step("vd", "Designing characters and backgrounds…", async () => {
    delete drafts.vd;
    await api("POST", "/api/visual_details");
    delete busy.vd; render();
    await generateImages((val("image_prompts") || []).map((p) => p.key));
  });
  on("#request-board", "click", requestBoard);
  on("#regen-vd", "click", requestBoard);
  document.querySelectorAll("[data-v]").forEach((el) => el.addEventListener("input", () => {
    const first = !drafts.vd;
    if (first) drafts.vd = clone(val("visual_details"));
    setPath(drafts.vd, el.dataset.v, el.value);
    if (first) render();
  }));
  on("#discard-vd", "click", () => { delete drafts.vd; render(); });
  // P2: [human modify] -> [tool compose] -> [model_3 generate] for changed prompts
  on("#save-vd", "click", () => step("vd", "Saving descriptions…", async () => {
    const before = Object.fromEntries((val("image_prompts") || []).map((p) => [p.key, p.prompt]));
    await api("PUT", "/api/visual_details", { visual_details: drafts.vd });
    delete drafts.vd; delete busy.vd; render();
    const changed = (val("image_prompts") || []).filter((p) => before[p.key] !== p.prompt || !(S.images || {})[p.key]).map((p) => p.key);
    await generateImages(changed);
  }));
  document.querySelectorAll("[data-regen-img]").forEach((b) => b.addEventListener("click", () => generateImages([b.dataset.regenImg])));
  on("#to-storyboard", "click", () => { tab = "storyboard"; render(); });

  // P3: request storyboard -> [model_1 generate] -> [tool compose] -> [model_3 generate]* -> [tool compose]
  on("#request-storyboard", "click", () => step("shots", "Planning shots for each dialogue turn…", async () => {
    await api("POST", "/api/shots");
    delete busy.shots; render();
    await drawShots((val("shot_descriptions") || []).map((s) => s.turn));
  }));
  document.querySelectorAll("[data-shot-img]").forEach((b) => b.addEventListener("click", () => drawShots([+b.dataset.shotImg])));
}

async function drawShots(turns) {
  busy.sb = "Drawing black-and-white shot illustrations…"; render();
  await pool(turns, 4, async (turn) => {
    busy["shot:" + turn] = "…"; render();
    try { await api("POST", "/api/shot_image", { turn }); } catch (e) { showError(`Shot ${turn}: ${e.message}`); }
    finally { delete busy["shot:" + turn]; render(); }
  });
  try { await api("POST", "/api/storyboard"); } catch (e) { showError(e.message); }
  delete busy.sb; render();
}

// ------------------------------------------------------------ boot
api("GET", "/api/state").then(() => {
  if (val("shot_descriptions")) tab = "storyboard";
  else if (val("visual_details")) tab = "board";
  render();
}).catch((e) => showError(e.message));
