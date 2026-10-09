// System X — single-page UI. Identifiers (r1…r24) follow design.json.
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
let S = null;            // public state from /api/state
let currentRun = null;   // full run record (r5 … r12, r21)
let kbHighlight = new Set();

async function api(path, body) {
  const opt = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const r = await fetch(path, opt);
  const j = await r.json();
  if (!r.ok || j.error && !j.steps) throw new Error(j.error || r.statusText);
  return j;
}

function pollJob(job, onUpdate) {
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const j = await api(`/api/jobs/${job.id}`);
        onUpdate(j);
        if (j.status === "done") return resolve(j);
        if (j.status === "error") return reject(Object.assign(new Error(j.error), { job: j }));
        setTimeout(tick, 900);
      } catch (e) { reject(e); }
    };
    onUpdate(job);
    tick();
  });
}

// ------------------------------------------------------------------ rendering helpers
const SQLKW = /\b(SELECT|FROM|WHERE|GROUP BY|ORDER BY|HAVING|JOIN|LEFT JOIN|INNER JOIN|ON|AS|AND|OR|NOT|IN|IS|NULL|WITH|CASE|WHEN|THEN|ELSE|END|SUM|COUNT|AVG|MIN|MAX|ROUND|DISTINCT|LIMIT|BETWEEN|LIKE|DESC|ASC|CAST|STRFTIME|COALESCE|UNION|ALL|BY)\b/gi;
function sql(code) {
  // tokenise strings first so keyword highlighting never touches their contents
  return `<pre class="sql">${String(code ?? "").split(/('(?:[^']|'')*')/).map((part, i) =>
    i % 2 ? `<span class="str">${esc(part)}</span>`
      : esc(part).replace(SQLKW, '<span class="kw">$1</span>').replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="num">$1</span>')
  ).join("")}</pre>`;
}
function prose(text) {
  // r9 candidates: paragraph + ```sql block
  return esc(text).split(/```sql\s*([\s\S]*?)```/i).map((p, i) => i % 2 ? sql(p.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&quot;/g, '"')) : `<p>${p.trim().replace(/\n/g, "<br>")}</p>`).join("");
}
const bar = (v) => `<span class="barbox"><span class="bar" style="width:${Math.round(Math.max(0, Math.min(1, v)) * 100)}%"></span></span>${(+v).toFixed(2)}`;
const kbTitle = (id) => { const e = (S?.kb || []).find((e) => e.id === id); return e ? esc(e.title) : `<i>${esc(id)}</i>`; };

function table(columns, rows, truncated) {
  if (!columns.length) return "<p class='hint'>No columns.</p>";
  const num = (v) => typeof v === "number";
  const fmt = (v) => v === null ? "<span class='hint'>null</span>" : num(v) && !Number.isInteger(v) ? v.toLocaleString(undefined, { maximumFractionDigits: 2 }) : esc(v);
  return `<div class="tablewrap"><table><thead><tr>${columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${
    rows.map((r) => `<tr>${r.map((v) => `<td class="${num(v) ? "n" : ""}">${fmt(v)}</td>`).join("")}</tr>`).join("")
  }</tbody></table></div><p class="hint">${rows.length} row(s)${truncated ? " — truncated" : ""}</p>`;
}

function entryView(e, extra = "") {
  const u = S?.usage?.[e.id];
  return `<div class="entry ${kbHighlight.has(e.id) ? "hl" : ""}" data-id="${esc(e.id)}">
    <span class="chip kind">${esc(e.kind)}</span> <span class="title">${esc(e.title)}</span>
    <div class="content">${esc(e.content)}</div>
    ${e.sql_hint ? sql(e.sql_hint) : ""}
    <div class="meta">${e.tables.map((t) => `<span class="chip">${esc(t)}</span>`).join("")} ${esc(e.origin || "")}
      ${u ? ` · used ${u.uses}× · 👍 ${u.good} · 👎 ${u.bad}` : ""} ${extra}</div></div>`;
}

function renderTrace(el, job, renderers) {
  el.innerHTML = `<div class="trace">${job.steps.map((s) => {
    const secs = s.ended && s.started ? `${(s.ended - s.started).toFixed(1)}s` : "";
    const body = s.status === "done" && renderers[s.key] ? renderers[s.key](s.output) : "";
    return `<div class="step ${s.status}"><div class="head"><span class="dot"></span>${esc(s.label)}<span class="time">${s.status === "running" ? "running…" : secs}</span></div>
      ${s.error ? `<div class="err">${esc(s.error)}</div>` : ""}${body}</div>`;
  }).join("")}</div>${job.status === "error" && !job.steps.some((s) => s.error) ? `<div class="err bad">${esc(job.error)}</div>` : ""}`;
}

// ------------------------------------------------------------------ state + left column
async function refresh() {
  S = await api("/api/state");
  renderSource();
  renderKB();
  renderHistory();
  const hasRun = !!currentRun?.r6;
  $("#p3-start").disabled = !hasRun || !S.kb.length;
  $("#p4-start").disabled = !hasRun;
}

function renderSource() {
  const src = S.source;
  $("#source").innerHTML = src ? `<p><b>r1</b> ${esc(src.name)} — ${src.tables.length} tables</p>` : "<p class='hint'>No data source connected.</p>";
  if (!src) { $("#tables").innerHTML = ""; $("#profiles").innerHTML = ""; return; }
  const chosen = new Set(S.selected.length ? S.selected : src.tables);
  if (!$("#tables").dataset.src || $("#tables").dataset.src !== src.path + S.selected.join()) {
    $("#tables").dataset.src = src.path + S.selected.join();
    $("#tables").innerHTML = `<h3>Select tables <small>[human select] → r2*</small></h3>` +
      src.tables.map((t) => `<label><input type="checkbox" value="${esc(t)}" ${chosen.has(t) ? "checked" : ""}> ${esc(t)}</label>`).join("") +
      `<div class="row"><button id="p1-run" class="primary">${S.kb.length ? "Rebuild" : "Build"} profiles &amp; knowledge</button></div>`;
    $("#p1-run").onclick = runP1;
  }
  $("#profiles-version").textContent = S.profiles.length ? `v${S.profiles_version}` : "";
  $("#profiles").innerHTML = S.profiles.map((p) => `<h3>${esc(p.table)} <small>${p.row_count} rows · v${p.version}</small></h3>
    <dl class="rec">${p.columns.map((c) => `<dt>${esc(c.name)}</dt><dd><code>${esc(c.type)}</code> ${c.distinct} distinct${c.nulls ? `, ${c.nulls} null` : ""} — ${c.samples.slice(0, 4).map((v) => `<span class="chip">${esc(v)}</span>`).join("")}</dd>`).join("")}</dl>
    ${p.foreign_keys.map((f) => `<div class="hint">FK ${esc(f.column)} → ${esc(f.references)}</div>`).join("")}
    ${p.feedback_notes.length ? `<div class="hint">${p.feedback_notes.length} feedback note(s): ${p.feedback_notes.map((n) => `<span class="chip">${esc(n.verdict)}</span>`).join("")}</div>` : ""}`).join("");
}

let viewedVersion = null;
async function renderKB() {
  const sel = $("#kb-version");
  const versions = S.kb_versions;
  sel.innerHTML = versions.length ? versions.slice().reverse().map((v) =>
    `<option value="${v.version}">v${v.version} · ${esc(v.step)} · ${esc(v.note)} (${v.size})</option>`).join("") : "<option>no versions yet</option>";
  const latest = versions.length ? versions[versions.length - 1].version : null;
  if (viewedVersion && viewedVersion !== latest && versions.some((v) => v.version === viewedVersion)) sel.value = viewedVersion;
  else viewedVersion = latest;
  $("#kb-revert").disabled = !viewedVersion || viewedVersion === latest;
  let entries = S.kb;
  if (viewedVersion && viewedVersion !== latest) entries = (await api(`/api/kb/versions/${viewedVersion}`)).entries;
  const f = $("#kb-filter").value.toLowerCase();
  const shown = entries.filter((e) => !f || JSON.stringify(e).toLowerCase().includes(f));
  $("#kb").innerHTML = shown.length ? shown.map((e) => entryView(e)).join("") : "<p class='hint'>No knowledge entries.</p>";
}

function renderHistory() {
  $("#history").innerHTML = `<option value="">Previous questions (${S.runs.length})…</option>` +
    S.runs.map((r) => `<option value="${r.id}">${esc(r.r5.slice(0, 80))}${r.verdict ? ` — ${esc(r.verdict)}` : ""}</option>`).join("");
}

// ------------------------------------------------------------------ process 1
async function runP1() {
  const tables = [...document.querySelectorAll("#tables input:checked")].map((i) => i.value);
  try {
    const job = await api("/api/p1", { tables });
    await pollJob(job, (j) => renderTrace($("#p1-trace"), j, {
      compose: (o) => `<p class="hint">${o.length} profiles composed.</p>`,
      generate: (o) => `<p class="hint">${o.length} knowledge entries generated.</p>`,
    }));
  } catch (e) { if (!e.job) alert(e.message); }
  kbHighlight = new Set();
  await refresh();
}

// ------------------------------------------------------------------ process 2 (+ feedback, process 5)
const runRenderers = {
  translate: (r6) => `<dl class="rec"><dt>request</dt><dd>${esc(r6.summary)}</dd>
    <dt>metrics</dt><dd>${r6.metrics.map((x) => `<span class="chip">${esc(x)}</span>`).join("") || "–"}</dd>
    <dt>dimensions</dt><dd>${r6.dimensions.map((x) => `<span class="chip">${esc(x)}</span>`).join("") || "–"}</dd>
    <dt>filters</dt><dd>${r6.filters.map((x) => `<span class="chip">${esc(x)}</span>`).join("") || "–"}</dd>
    <dt>time range</dt><dd>${esc(r6.time_range) || "–"}</dd><dt>expected</dt><dd>${esc(r6.expected_output)}</dd></dl>`,
  match: (r7) => r7.map((m) => `<div><span class="chip">${esc(m.table)}</span>${bar(m.relevance)} <span class="hint">${esc(m.reason)}</span></div>`).join(""),
  select: (r8) => r8.length ? r8.map((s) => `<div>• ${kbTitle(s.entry_id)} <span class="hint">— ${esc(s.reason)}</span></div>`).join("") : "<p class='hint'>No knowledge selected.</p>",
  generate: (r9) => `<div class="cands">${r9.map((c, i) => `<div class="cand" id="cand-${i}"><b>Candidate ${i + 1}</b>${prose(c)}<div class="status" id="cand-status-${i}"></div></div>`).join("")}</div>`,
  execute: (r10) => r10.map((x, i) => `<div class="status">Candidate ${i + 1}: ${x.ok ? `<span class="ok">ran in ${x.ms} ms</span>` : `<span class="bad">${esc(x.error)}</span>`}</div>`).join(""),
  extract: (r11) => r11.map((x, i) => `<div class="status">Candidate ${i + 1}: ${x.ok ? `${x.rows.length} rows × ${x.columns.length} columns` : "no result"}</div>`).join(""),
  compose: (r12) => r12.ok
    ? `<h3>Answer <small>r12 · from candidate ${r12.chosen + 1} · ${r12.agreement}/${r12.candidates} candidates agree</small></h3>${table(r12.columns, r12.rows, r12.truncated)}`
    : `<p class="bad">No candidate produced a result: ${esc(r12.error)}</p>`,
};

function runToJob(run) {
  const keys = [["translate", "r6", "[model_1 translate] r5 → r6 structured request"], ["match", "r7", "[model_2 match] r6 + r3* → r7* relevant tables"],
    ["select", "r8", "[model_1 select] r7* + r4* → r8* relevant knowledge"], ["generate", "r9", "[model_1 generate]~ → r9* candidate solutions"],
    ["execute", "r10", "[tool_1 execute] r9* → r10* executed SQL"], ["extract", "r11", "[tool_1 extract] r10* → r11* result records"],
    ["compose", "r12", "[tool_1 compose] r11* → r12 answer table"]];
  return { status: "done", steps: keys.map(([key, id, label]) => ({ key, label, status: run[id] ? "done" : "skipped", output: run[id] })) };
}

function renderRunShell(question) {
  $("#run").innerHTML = `<div class="card"><h2>Question <small>r5</small></h2><p>${esc(question)}</p><div id="run-trace"></div></div>
    <div class="card" id="feedback-card" hidden></div><div id="p5-box"></div>`;
}

async function ask() {
  const q = $("#question").value.trim();
  if (!q) return;
  currentRun = null;
  $("#maint").innerHTML = "";
  renderRunShell(q);
  $("#ask").disabled = true;
  try {
    const job = await api("/api/p2", { question: q });
    const done = await pollJob(job, (j) => renderTrace($("#run-trace"), j, runRenderers));
    currentRun = await api(`/api/runs/${done.result.run_id}`);
    showRun(currentRun);
  } catch (e) { if (!e.job) $("#run-trace").innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
  $("#ask").disabled = false;
  await refresh();
}

function showRun(run) {
  if (!$("#run-trace")) renderRunShell(run.r5);
  renderTrace($("#run-trace"), runToJob(run), runRenderers);
  if (run.r12?.chosen != null) $(`#cand-${run.r12.chosen}`)?.classList.add("chosen");
  (run.r10 || []).forEach((x, i) => {
    const el = $(`#cand-status-${i}`);
    if (el) el.innerHTML = x.ok ? `<span class="ok">✓ executed</span>${run.r12?.chosen === i ? " — <b>used for the answer</b>" : ""}` : `<span class="bad">✗ ${esc(x.error)}</span>`;
  });
  renderFeedback(run);
  if (run.p5) renderP5Result(run.p5);
}

// process 5 — [human evaluate] → r21
function renderFeedback(run) {
  const card = $("#feedback-card");
  card.hidden = false;
  const fb = run.r21;
  card.innerHTML = `<h2>5 · Judge this answer <small>[human evaluate] → r21</small></h2>
    ${fb ? `<p>Already judged: <b>${esc(fb.verdict)}</b>${fb.comment ? ` — ${esc(fb.comment)}` : ""}. You can judge again.</p>` : ""}
    <div class="row verdicts">${["correct", "partially correct", "incorrect"].map((v) => `<button data-v="${v}">${v}</button>`).join("")}</div>
    <div class="form"><label>What is wrong or missing? (comment)</label><textarea id="fb-comment" rows="2"></textarea>
    <label>What should the answer be / how should it be computed? (optional)</label><textarea id="fb-expected" rows="2"></textarea></div>
    <div class="row"><button id="fb-submit" class="primary" disabled>Submit feedback &amp; update knowledge</button></div>`;
  let verdict = null;
  card.querySelectorAll(".verdicts button").forEach((b) => b.onclick = () => {
    verdict = b.dataset.v;
    card.querySelectorAll(".verdicts button").forEach((x) => x.classList.toggle("on", x === b));
    $("#fb-submit").disabled = false;
  });
  $("#fb-submit").onclick = async () => {
    $("#fb-submit").disabled = true;
    const before = new Set(S.kb.map((e) => JSON.stringify(e)));
    try {
      const job = await api("/api/p5", { run_id: run.id, feedback: { verdict, comment: $("#fb-comment").value, expected: $("#fb-expected").value } });
      const box = $("#p5-box");
      box.innerHTML = `<div class="card"><h2>Learning from feedback <small>process 5</small></h2><div id="p5-trace"></div></div>`;
      const done = await pollJob(job, (j) => renderTrace($("#p5-trace"), j, p5Renderers));
      await refresh();
      kbHighlight = new Set(S.kb.filter((e) => !before.has(JSON.stringify(e))).map((e) => e.id));
      renderKB();
      currentRun = await api(`/api/runs/${run.id}`);
      renderFeedback(currentRun);
    } catch (e) { if (!e.job) alert(e.message); $("#fb-submit").disabled = false; }
  };
}

let p5Candidates = [];
const p5Renderers = {
  compose: (o) => `<p class="hint">Feedback attached to ${o.tables_updated.map((t) => `<span class="chip">${esc(t)}</span>`).join("") || "no"} profile(s); profiles now v${o.profiles_version}.</p>`,
  match: runRenderers.match,
  modify: (o) => o.changed.length ? `<p>Revised ${o.changed.length} entr${o.changed.length > 1 ? "ies" : "y"}:</p>` + o.entries.filter((e) => o.changed.includes(e.id)).map((e) => entryView(e)).join("") : "<p class='hint'>No existing entry needed changes.</p>",
  generate: (r22) => { p5Candidates = r22; return r22.length ? r22.map((e, i) => `<div><b>#${i}</b>${entryView(e)}</div>`).join("") : "<p class='hint'>No new candidate entries.</p>"; },
  evaluate: (r23) => r23.map((s) => `<div>#${s.index} ${bar(s.score)} <span class="hint">${esc(s.reason)}</span></div>`).join(""),
  select: (r24) => `<p>${r24.length ? `Accepted ${r24.map((i) => `#${i}`).join(", ")}` : "None reached the threshold (0.7)."}</p>`,
  merge: (kb) => `<p class="hint">Knowledge base now has ${kb.length} entries.</p>`,
};
function renderP5Result(p5) {
  const box = $("#p5-box");
  box.innerHTML = `<div class="card"><h2>Last learning round <small>r22* · r23* · r24*</small></h2>${
    p5.r22.map((e, i) => { const s = p5.r23.find((x) => x.index === i); return `<div>${entryView(e, `· score ${s ? s.score : "–"} ${p5.r24.includes(i) ? "<b class='ok'>accepted</b>" : "<span class='warn'>rejected</span>"}`)}</div>`; }).join("") || "<p class='hint'>No new entries proposed.</p>"}</div>`;
}

// ------------------------------------------------------------------ processes 3 & 4 (right column)
function entryForm(e, title, note) {
  const tables = S.profiles.map((p) => p.table);
  return `<div class="card form" id="draft-form"><h2>${title}</h2>${note || ""}
    <label>kind</label><select id="d-kind">${["table", "column", "metric", "join", "rule", "glossary"].map((k) => `<option ${k === e.kind ? "selected" : ""}>${k}</option>`).join("")}</select>
    <label>title</label><input id="d-title" value="${esc(e.title)}">
    <label>content</label><textarea id="d-content" rows="6">${esc(e.content)}</textarea>
    <label>tables</label><div>${tables.map((t) => `<label style="display:inline-flex;gap:4px;margin-right:8px;color:inherit"><input type="checkbox" style="width:auto" class="d-table" value="${esc(t)}" ${e.tables.includes(t) ? "checked" : ""}>${esc(t)}</label>`).join("")}</div>
    <label>SQL hint</label><textarea id="d-sql" rows="3" style="font-family:ui-monospace,monospace">${esc(e.sql_hint)}</textarea>
    <div class="row"><button id="d-apply" class="primary">Apply to knowledge base</button><button id="d-regen">Regenerate</button><button id="d-discard" class="ghost">Discard</button></div>
    <div id="d-trace"></div></div>`;
}
function readForm(id) {
  return { id, kind: $("#d-kind").value, title: $("#d-title").value, content: $("#d-content").value,
    tables: [...document.querySelectorAll(".d-table:checked")].map((i) => i.value), sql_hint: $("#d-sql").value };
}

async function startP3() {
  const box = $("#maint");
  box.innerHTML = `<div class="card"><h2>3 · Refine knowledge</h2><div id="p3-trace"></div></div><div id="p3-form"></div>`;
  try {
    const job = await api("/api/p3/start", { run_id: currentRun.id });
    const done = await pollJob(job, (j) => renderTrace($("#p3-trace"), j, {
      select: (r13) => r13.map((s) => `<div>• ${kbTitle(s.entry_id)}</div>`).join(""),
      score: (r14) => r14.map((s) => `<div>${kbTitle(s.entry_id)} ${bar(s.score)} <span class="hint">used ${s.uses}× 👍${s.good} 👎${s.bad}</span></div>`).join(""),
      pick: (r15) => `<p>Weakest: <b>${kbTitle(r15.entry_id)}</b> (${r15.score})</p>`,
      critique: (r16) => `<ul>${r16.issues.map((i) => `<li>${esc(i)}</li>`).join("")}</ul><p><i>${esc(r16.instructions)}</i></p>`,
      draft: () => `<p class="hint">Draft ready — review and edit it below.</p>`,
    }));
    const { r17, original } = done.result;
    $("#p3-form").innerHTML = entryForm(r17, "Review revision <small>[human specify] r17 → r18</small>",
      `<details><summary class="hint">Original entry</summary>${entryView(original)}</details>`);
    $("#d-discard").onclick = () => { box.innerHTML = ""; };
    $("#d-regen").onclick = startP3;
    $("#d-apply").onclick = async () => {
      $("#d-apply").disabled = true;
      try {
        const j2 = await api("/api/p3/finish", { entry: readForm(r17.id) });
        await pollJob(j2, (j) => renderTrace($("#d-trace"), j, { modify: (kb) => `<p class="ok">Applied. Knowledge base updated (${kb.length} entries).</p>` }));
        kbHighlight = new Set([r17.id]);
        await refresh();
      } catch (e) { if (!e.job) alert(e.message); $("#d-apply").disabled = false; }
    };
  } catch (e) { if (!e.job) $("#p3-trace").innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
}

async function startP4() {
  const box = $("#maint");
  box.innerHTML = `<div class="card"><h2>4 · Add knowledge</h2><div id="p4-trace"></div></div><div id="p4-form"></div>`;
  try {
    const job = await api("/api/p4/start", { run_id: currentRun.id });
    const done = await pollJob(job, (j) => renderTrace($("#p4-trace"), j, {
      select: (r13) => r13.length ? r13.map((s) => `<div>• ${kbTitle(s.entry_id)}</div>`).join("") : "<p class='hint'>Nothing relevant yet.</p>",
      draft: () => `<p class="hint">Proposal ready — review and edit it below.</p>`,
    }));
    const { r19 } = done.result;
    $("#p4-form").innerHTML = entryForm(r19, "Review new entry <small>[human specify] r19 → r20</small>");
    $("#d-discard").onclick = () => { box.innerHTML = ""; };
    $("#d-regen").onclick = startP4;
    $("#d-apply").onclick = async () => {
      $("#d-apply").disabled = true;
      const before = new Set(S.kb.map((e) => e.id));
      try {
        const j2 = await api("/api/p4/finish", { entry: readForm(null) });
        await pollJob(j2, (j) => renderTrace($("#d-trace"), j, { expand: (kb) => `<p class="ok">Added. Knowledge base now has ${kb.length} entries.</p>` }));
        await refresh();
        kbHighlight = new Set(S.kb.filter((e) => !before.has(e.id)).map((e) => e.id));
        renderKB();
      } catch (e) { if (!e.job) alert(e.message); $("#d-apply").disabled = false; }
    };
  } catch (e) { if (!e.job) $("#p4-trace").innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
}

// ------------------------------------------------------------------ wiring
$("#use-sample").onclick = async () => {
  if (S?.kb.length && !confirm("Switching the data source clears profiles, knowledge and history. Continue?")) return;
  try { await api("/api/source/sample", {}); currentRun = null; $("#run").innerHTML = ""; $("#maint").innerHTML = ""; await refresh(); } catch (e) { alert(e.message); }
};
$("#upload").onchange = async (ev) => {
  const f = ev.target.files[0];
  if (!f) return;
  if (S?.kb.length && !confirm("Switching the data source clears profiles, knowledge and history. Continue?")) return;
  const r = await fetch("/api/source/upload", { method: "POST", headers: { "X-Filename": f.name }, body: f });
  const j = await r.json();
  if (!r.ok) return alert(j.error);
  currentRun = null; $("#run").innerHTML = ""; $("#maint").innerHTML = "";
  await refresh();
};
$("#ask").onclick = ask;
$("#question").onkeydown = (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) ask(); };
$("#history").onchange = async (e) => {
  if (!e.target.value) return;
  currentRun = await api(`/api/runs/${e.target.value}`);
  $("#question").value = currentRun.r5;
  $("#maint").innerHTML = "";
  renderRunShell(currentRun.r5);
  showRun(currentRun);
  await refresh();
};
$("#p3-start").onclick = startP3;
$("#p4-start").onclick = startP4;
$("#kb-version").onchange = (e) => { viewedVersion = +e.target.value; renderKB(); };
$("#kb-revert").onclick = async () => { await api("/api/kb/revert", { version: viewedVersion }); viewedVersion = null; await refresh(); };
$("#kb-filter").oninput = () => renderKB();
$("#reset").onclick = async () => { if (confirm("Clear all state?")) { await api("/api/reset", {}); currentRun = null; $("#run").innerHTML = ""; $("#maint").innerHTML = ""; $("#tables").dataset.src = ""; await refresh(); } };
refresh();
