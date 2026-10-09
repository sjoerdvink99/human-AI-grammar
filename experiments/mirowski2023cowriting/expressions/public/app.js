// System X frontend. Application state is named after the design's identifiers (without versions).
// Processes P1–P10 of design.json are marked in comments where they are implemented.
import { PROMPT_SETS } from './shared/promptSets.js';
import * as T from './shared/tools.js';

const STORAGE_KEY = 'system-x-project-v1';

const EMPTY = () => ({
  log_line: '',
  prompt_set_id: 'drama',
  prompt_prefixes: null,
  title_prompt: '',
  title: '',
  title_candidates: [],
  title_selection: null,
  character_prompt: '',
  characters: [],
  character_rounds: [],
  character_round_index: 0,
  plot_prompt: '',
  scenes: [],
  location_prompts: {},
  locations: [],
  scene_characters: [],
  dialogue_prompts: {},
  dialogues: {},
  script: '',
  script_edited: false,
});

let state = load();
const ui = {
  tab: 'title',
  busy: null, // label of the running model operation (only one at a time)
  error: null,
  progress: [],
  location_selection: 0,
  scene_selection: null, // P7 scene_selection_1 / P8 dialogue_selection_1 (scene id)
};

function load() {
  try {
    return { ...EMPTY(), ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') };
  } catch {
    return EMPTY();
  }
}
function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

// ---------- helpers ----------
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
const $ = (sel) => document.querySelector(sel);
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 4000);
}
function promptDetails(label, text) {
  if (!text) return null;
  return h('details', { class: 'prompt' }, h('summary', {}, label), h('pre', {}, text));
}
function modelButton(label, onClick, opts = {}) {
  const running = ui.busy === (opts.busyKey || label);
  return h(
    'button',
    { class: opts.primary ? 'primary' : '', disabled: !!ui.busy || opts.disabled, onclick: onClick, title: opts.title },
    running ? h('span', { class: 'spinner' }) : null,
    label,
  );
}

// The one client-side entry point to every [model ...] step (server: src/ops.js -> src/model.js).
async function model(op, prompt, params = {}) {
  const res = await fetch(`/api/model/${op}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt, params }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body.output;
}

async function withBusy(label, fn) {
  if (ui.busy) return;
  ui.busy = label;
  ui.error = null;
  render();
  try {
    await fn();
  } catch (e) {
    ui.error = `${label}: ${e.message}`;
    toast(ui.error);
  } finally {
    ui.busy = null;
    save();
    render();
  }
}

// Script follows the stages until the author edits it by hand (script_2, P10).
function recomposeScriptIfClean() {
  if (!state.script_edited && state.scenes.length) {
    state.script = T.composeScript(state);
  }
}

// ---------- P1: full pipeline ----------
const P1_STEPS = [
  'Compose title prompt',
  'Generate title',
  'Compose character prompt',
  'Generate characters',
  'Compose plot prompt',
  'Generate plot',
  'Extract location names',
  'Compose location prompts',
  'Generate locations',
  'Match characters to scenes',
  'Compose dialogue prompts',
  'Generate dialogue',
  'Compose script',
];

function step(i, status) {
  ui.progress[i] = status;
  renderProgress();
}

async function runPipeline() {
  const log_line = $('#log-line').value.trim();
  if (!log_line) return toast('Write a log line first.');
  const hasWork = state.scenes.length || state.title;
  if (hasWork && !confirm('Write a new script? This replaces the current title, characters, plot, locations, dialogue and script.')) return;

  const fresh = EMPTY();
  fresh.log_line = log_line;
  fresh.prompt_set_id = state.prompt_set_id;
  state = fresh;
  ui.progress = P1_STEPS.map(() => 'pending');
  ui.scene_selection = null;
  ui.location_selection = 0;

  await withBusy('Write script', async () => {
    let i = 0;
    const run = async (fn) => {
      step(i, 'running');
      try {
        await fn();
      } catch (e) {
        step(i, 'error');
        throw e;
      }
      step(i++, 'done');
      save();
      render();
    };
    // [human select] prompt_sets_1 -> prompt_prefixes_1
    state.prompt_prefixes = T.selectPromptPrefixes(state.prompt_set_id);
    await run(async () => { state.title_prompt = T.composeTitlePrompt(state); });
    await run(async () => { state.title = await model('generate_title', state.title_prompt); ui.tab = 'title'; });
    await run(async () => { state.character_prompt = T.composeCharacterPrompt(state); });
    await run(async () => {
      state.characters = await model('generate_characters', state.character_prompt);
      state.character_rounds = [structuredClone(state.characters)];
      state.character_round_index = 0;
      ui.tab = 'characters';
    });
    await run(async () => { state.plot_prompt = T.composePlotPrompt(state); });
    await run(async () => { state.scenes = T.assignSceneIds(await model('generate_scenes', state.plot_prompt)); ui.tab = 'plot'; });
    await generateLocationsAndDialogue(run);
    await run(async () => { state.script = T.composeScript(state); state.script_edited = false; ui.tab = 'script'; });
  });
}

// P1 stages from location extraction to dialogue generation. Also reused after P4/P5 change the scenes,
// for scenes and places that do not have a location description or dialogue yet.
async function generateLocationsAndDialogue(run) {
  const s = state;
  let location_names = [];
  // [tool extract] scenes_1 -> location_names_1
  await run(async () => {
    location_names = T.extractLocationNames(s.scenes).filter((n) => !T.findLocation(s.locations, n));
  });
  // [tool compose] -> location_prompts_1*
  await run(async () => {
    for (const name of location_names) s.location_prompts[name] = T.composeLocationPrompt({ ...s, name });
  });
  // [model generate]~ -> locations_1*
  await run(async () => {
    const results = await Promise.all(
      location_names.map((name) => model('generate_location', s.location_prompts[name], { name })),
    );
    s.locations = [...s.locations, ...results];
    ui.tab = 'locations';
  });
  // [tool match] scenes_1 + characters_1 -> scene_characters_1*
  await run(async () => { s.scene_characters = T.matchSceneCharacters(s.scenes, s.characters); });
  // [tool compose] -> dialogue_prompts_1*
  const todo = s.scenes.map((sc, i) => [sc, i]).filter(([sc]) => !s.dialogues[sc.id]);
  await run(async () => {
    for (const [sc, i] of todo) {
      s.dialogue_prompts[sc.id] = T.composeDialoguePrompt({ ...s, sceneIndex: i });
    }
  });
  // [model generate]~ -> dialogues_1*  (rendered as each scene arrives)
  await run(async () => {
    ui.tab = 'dialogue';
    await Promise.all(
      todo.map(async ([sc]) => {
        s.dialogues[sc.id] = await model('generate_dialogue', s.dialogue_prompts[sc.id]);
        save();
        render();
      }),
    );
  });
}

// ---------- rendering ----------
const TABS = [
  ['title', 'Title'],
  ['characters', 'Characters'],
  ['plot', 'Plot'],
  ['locations', 'Locations'],
  ['dialogue', 'Dialogue'],
  ['script', 'Script'],
];

function render() {
  renderSidebar();
  renderTabs();
  const view = $('#view');
  const scrollY = window.scrollY;
  view.replaceChildren(
    ({ title: viewTitle, characters: viewCharacters, plot: viewPlot, locations: viewLocations, dialogue: viewDialogue, script: viewScript }[ui.tab])(),
  );
  window.scrollTo(0, scrollY);
}

function renderSidebar() {
  const ll = $('#log-line');
  if (document.activeElement !== ll) ll.value = state.log_line;
  $('#prompt-sets').replaceChildren(
    ...PROMPT_SETS.map((p) =>
      h(
        'button',
        {
          class: `set-card ${state.prompt_set_id === p.id ? 'selected' : ''}`,
          onclick: () => { state.prompt_set_id = p.id; save(); renderSidebar(); },
          disabled: !!ui.busy,
        },
        h('strong', {}, p.name),
        h('small', {}, p.description),
      ),
    ),
  );
  const btn = $('#run-pipeline');
  btn.disabled = !!ui.busy;
  btn.replaceChildren(ui.busy === 'Write script' ? h('span', { class: 'spinner' }) : '', 'Write script');
  renderProgress();
}

function renderProgress() {
  $('#progress').replaceChildren(
    ...(ui.progress.length ? P1_STEPS.map((label, i) => h('li', { class: ui.progress[i] }, label)) : []),
  );
}

function renderTabs() {
  const counts = {
    characters: state.characters.length,
    plot: state.scenes.length,
    locations: state.locations.length,
    dialogue: Object.keys(state.dialogues).filter((id) => state.scenes.some((s) => s.id === id)).length,
  };
  $('#tabs').replaceChildren(
    ...TABS.map(([id, label]) =>
      h(
        'button',
        { class: ui.tab === id ? 'active' : '', onclick: () => { ui.tab = id; render(); } },
        label,
        counts[id] ? h('span', { class: 'count' }, counts[id]) : null,
      ),
    ),
  );
}

function errorLine() {
  return ui.error ? h('p', { class: 'error' }, ui.error) : null;
}

// ---------- P2: title candidates ----------
function viewTitle() {
  if (!state.title) return h('div', { class: 'empty' }, 'Write a log line, choose a prompt set and press “Write script”.');
  return h(
    'div',
    {},
    h('p', { class: 'hint' }, 'Title'),
    h('div', { class: 'title-display' }, state.title),
    promptDetails('Title prompt', state.title_prompt),
    h(
      'div',
      { class: 'toolbar' },
      modelButton('Suggest alternative titles', () =>
        withBusy('Suggest alternative titles', async () => {
          // P2 [model generate]~ title_prompt_1 -> title_candidates_1*
          state.title_candidates = await model('generate_title_candidates', state.title_prompt);
          state.title_selection = null;
        }),
      ),
    ),
    errorLine(),
    state.title_candidates.length
      ? h(
          'div',
          { class: 'list candidates' },
          h('p', { class: 'hint' }, 'Pick a title to use it:'),
          state.title_candidates.map((c, i) =>
            h(
              'button',
              {
                class: state.title_selection === i ? 'selected' : '',
                onclick: () => {
                  // P2 [human select] -> title_selection_1; [tool extract] -> title_2
                  state.title_selection = i;
                  state.title = T.extractTitle(state.title_candidates, i);
                  recomposeScriptIfClean();
                  save();
                  render();
                },
              },
              c,
            ),
          ),
        )
      : null,
  );
}

// ---------- P3 (regenerate loop) and P4 (edit characters -> new plot) ----------
function viewCharacters() {
  if (!state.characters.length && !state.character_prompt)
    return h('div', { class: 'empty' }, 'Characters appear here after the title is generated.');
  const rounds = state.character_rounds;
  const ri = state.character_round_index;
  const setRound = (i) => {
    state.character_round_index = i;
    state.characters = structuredClone(rounds[i]);
    save();
    render();
  };
  const regenerate = (request, label) =>
    withBusy(label, async () => {
      // P3 [human specify] character_regeneration_request_1 -> [model generate]~ -> characters_1 (loop)
      const out = await model('generate_characters', state.character_prompt, { request, characters: state.characters });
      state.characters = request === 'add_one' ? [...state.characters, ...out] : out;
      rounds.push(structuredClone(state.characters));
      state.character_round_index = rounds.length - 1;
    });
  const edit = () => {
    // P4 [human modify] characters_1 -> characters_2 (edits stay in the current round)
    rounds[ri] = structuredClone(state.characters);
    save();
  };

  return h(
    'div',
    {},
    h('h2', {}, 'Characters'),
    promptDetails('Character prompt', state.character_prompt),
    h(
      'div',
      { class: 'toolbar' },
      modelButton('Regenerate all characters', () => regenerate('regenerate_all', 'Regenerate all characters'), { disabled: !state.character_prompt }),
      modelButton('Add one more character', () => regenerate('add_one', 'Add one more character'), { disabled: !state.character_prompt }),
      rounds.length > 1
        ? h(
            'span',
            { class: 'hint' },
            h('button', { class: 'link', disabled: ri === 0 || !!ui.busy, onclick: () => setRound(ri - 1) }, '◀'),
            ` Round ${ri + 1} of ${rounds.length} `,
            h('button', { class: 'link', disabled: ri === rounds.length - 1 || !!ui.busy, onclick: () => setRound(ri + 1) }, '▶'),
          )
        : null,
    ),
    errorLine(),
    h(
      'div',
      { class: 'grid' },
      state.characters.map((c, i) =>
        h(
          'div',
          { class: 'card' },
          h(
            'div',
            { class: 'row' },
            h('input', { type: 'text', value: c.name, oninput: (e) => { c.name = e.target.value; edit(); } }),
            h('button', { class: 'link danger', title: 'Remove character', onclick: () => { state.characters.splice(i, 1); edit(); render(); } }, '✕'),
          ),
          h('textarea', { rows: 4, value: c.description, oninput: (e) => { c.description = e.target.value; edit(); } }),
        ),
      ),
      h(
        'button',
        { class: 'card', style: 'align-items:center;justify-content:center;color:var(--muted)', onclick: () => { state.characters.push({ name: 'New character', description: '' }); if (!rounds.length) rounds.push([]); edit(); render(); } },
        '+ Add character',
      ),
    ),
    h(
      'div',
      { class: 'toolbar' },
      modelButton('Regenerate plot from these characters', () => {
        if (state.scenes.length && !confirm('Replace the whole plot? Dialogue for the current scenes will be discarded.')) return;
        withBusy('Regenerate plot from these characters', async () => {
          const characters = state.characters.filter((c) => c.name.trim());
          if (!characters.length) throw new Error('Add at least one character');
          // P4 [tool compose] log_line + prompt_prefixes + characters_2 -> plot_prompt_2 (no title in this state)
          state.plot_prompt = T.composePlotPrompt({
            log_line: state.log_line,
            prompt_prefixes: state.prompt_prefixes || T.selectPromptPrefixes(state.prompt_set_id),
            characters,
          });
          // P4 [model generate]~ -> scenes_2
          state.scenes = T.assignSceneIds(await model('generate_scenes', state.plot_prompt));
          state.dialogues = {};
          state.dialogue_prompts = {};
          state.scene_characters = T.matchSceneCharacters(state.scenes, state.characters);
          recomposeScriptIfClean();
          ui.tab = 'plot';
        });
      }, { primary: true, disabled: !state.characters.length || !state.log_line }),
      h('span', { class: 'hint' }, 'Uses your edited characters and the current log line.'),
    ),
  );
}

// ---------- P5: edit scenes and continue the plot ----------
function missingCount() {
  const missingDialogue = state.scenes.filter((s) => !state.dialogues[s.id]).length;
  const missingLocations = T.extractLocationNames(state.scenes).filter((n) => !T.findLocation(state.locations, n)).length;
  return { missingDialogue, missingLocations };
}

function fillMissingButton() {
  const { missingDialogue, missingLocations } = missingCount();
  const running = ui.busy === 'Generate missing';
  if (!running && (!state.scenes.length || (!missingDialogue && !missingLocations))) return null;
  return modelButton(
    running ? 'Generating missing locations & dialogue…' : `Generate missing locations (${missingLocations}) & dialogue (${missingDialogue})`,
    () =>
      withBusy('Generate missing', async () => {
        if (!state.prompt_prefixes) state.prompt_prefixes = T.selectPromptPrefixes(state.prompt_set_id);
        const tab = ui.tab;
        await generateLocationsAndDialogue(async (fn) => { await fn(); save(); });
        ui.tab = tab;
        recomposeScriptIfClean();
      }),
    { busyKey: 'Generate missing' },
  );
}

function viewPlot() {
  if (!state.scenes.length) return h('div', { class: 'empty' }, 'The plot outline appears here after the characters are generated.');
  const edit = () => { recomposeScriptIfClean(); save(); };
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= state.scenes.length) return;
    [state.scenes[i], state.scenes[j]] = [state.scenes[j], state.scenes[i]];
    edit();
    render();
  };
  return h(
    'div',
    {},
    h('h2', {}, 'Plot'),
    promptDetails('Plot prompt', state.plot_prompt),
    h(
      'div',
      { class: 'toolbar' },
      modelButton('Continue plot', () =>
        withBusy('Continue plot', async () => {
          // P5 [tool compose] plot_prompt_1 + scenes_3 -> plot_continuation_prompt_1
          const prompt = T.composePlotContinuationPrompt({ plot_prompt: state.plot_prompt, scenes: state.scenes });
          // P5 [model expand]~ -> scenes_4
          const more = T.assignSceneIds(await model('expand_scenes', prompt));
          state.scenes = [...state.scenes, ...more];
          recomposeScriptIfClean();
        }),
      { disabled: !state.plot_prompt }),
      fillMissingButton(),
    ),
    errorLine(),
    h(
      'div',
      { class: 'stack' },
      state.scenes.map((s, i) => {
        // P5 [human modify] scenes_1 -> scenes_3
        const matched = (state.scene_characters.find((m) => m.scene_id === s.id) || {}).characters || [];
        return h(
          'div',
          { class: 'card scene' },
          h('div', { class: 'num' }, i + 1),
          h(
            'div',
            { class: 'fields' },
            h('input', { type: 'text', value: s.place, placeholder: 'Place', title: 'Place', oninput: (e) => { s.place = e.target.value; edit(); } }),
            h('input', { type: 'text', value: s.plot_element, placeholder: 'Plot element', title: 'Plot element', oninput: (e) => { s.plot_element = e.target.value; edit(); } }),
            h('textarea', { rows: 3, value: s.beat, placeholder: 'Beat', oninput: (e) => { s.beat = e.target.value; edit(); } }),
            h(
              'div',
              { class: 'chips', style: 'grid-column:1/-1' },
              matched.map((n) => h('span', { class: 'chip' }, n)),
              state.dialogues[s.id] ? h('span', { class: 'badge' }, 'dialogue') : h('span', { class: 'badge warn' }, 'no dialogue'),
            ),
          ),
          h(
            'div',
            { class: 'side' },
            h('button', { title: 'Move up', onclick: () => move(i, -1) }, '↑'),
            h('button', { title: 'Move down', onclick: () => move(i, 1) }, '↓'),
            h('button', { class: 'danger', title: 'Delete scene', onclick: () => { state.scenes.splice(i, 1); edit(); render(); } }, '✕'),
          ),
        );
      }),
      h(
        'button',
        { onclick: () => { state.scenes.push(...T.assignSceneIds([{ place: '', plot_element: '', beat: '' }])); edit(); render(); } },
        '+ Add scene',
      ),
    ),
  );
}

// ---------- P6: select and edit a location ----------
function viewLocations() {
  if (!state.locations.length) return h('div', { class: 'empty' }, 'Locations appear here after the plot is generated.', h('div', { class: 'toolbar', style: 'justify-content:center' }, fillMissingButton()));
  const idx = Math.min(ui.location_selection, state.locations.length - 1);
  const loc = state.locations[idx];
  const scenesHere = state.scenes.map((s, i) => [s, i]).filter(([s]) => T.findLocation([loc], s.place));
  return h(
    'div',
    {},
    h('h2', {}, 'Locations'),
    h('div', { class: 'toolbar' }, fillMissingButton()),
    errorLine(),
    h(
      'div',
      { class: 'split' },
      h(
        'div',
        { class: 'list' },
        state.locations.map((l, i) =>
          // P6 [human select] -> location_selection_1
          h('button', { class: i === idx ? 'selected' : '', onclick: () => { ui.location_selection = i; render(); } }, l.name),
        ),
      ),
      h(
        'div',
        { class: 'card' },
        h('h3', {}, loc.name),
        h('p', { class: 'hint' }, scenesHere.length ? `Used in scene ${scenesHere.map(([, i]) => i + 1).join(', ')}` : 'Not used by any scene'),
        // P6 [human modify] locations_1 -> locations_2
        h('textarea', { rows: 10, value: loc.description, oninput: (e) => { loc.description = e.target.value; recomposeScriptIfClean(); save(); } }),
        promptDetails('Location prompt', state.location_prompts[loc.name]),
      ),
    ),
  );
}

// ---------- P7 (edit dialogue) and P8 (continue dialogue) ----------
function viewDialogue() {
  if (!state.scenes.length) return h('div', { class: 'empty' }, 'Dialogue appears here after locations are generated.');
  if (!state.scenes.some((s) => s.id === ui.scene_selection)) ui.scene_selection = state.scenes[0].id;
  const sid = ui.scene_selection;
  const i = state.scenes.findIndex((s) => s.id === sid);
  const scene = state.scenes[i];
  const dialogue = state.dialogues[sid];
  const loc = T.findLocation(state.locations, scene.place);
  const pending = ['Write script', 'Generate missing'].includes(ui.busy) && !dialogue;

  return h(
    'div',
    {},
    h('h2', {}, 'Dialogue'),
    h('div', { class: 'toolbar' }, fillMissingButton()),
    errorLine(),
    h(
      'div',
      { class: 'split' },
      h(
        'div',
        { class: 'list' },
        state.scenes.map((s, j) =>
          // P7 [human select] -> scene_selection_1 ; P8 [human select] -> dialogue_selection_1
          h(
            'button',
            { class: s.id === sid ? 'selected' : '', onclick: () => { ui.scene_selection = s.id; render(); } },
            `${j + 1}. ${s.place || 'Untitled place'}`,
            h('small', {}, state.dialogues[s.id] ? s.plot_element : ['Write script', 'Generate missing'].includes(ui.busy) ? 'writing…' : 'no dialogue yet'),
          ),
        ),
      ),
      h(
        'div',
        { class: 'card' },
        h('h3', {}, `Scene ${i + 1}. ${scene.place}`),
        h('p', { class: 'hint' }, `${scene.plot_element} — ${scene.beat}`),
        loc ? h('p', { class: 'hint' }, h('em', {}, loc.description)) : null,
        pending
          ? h('p', { class: 'hint' }, h('span', { class: 'spinner' }), 'Writing dialogue…')
          : dialogue != null
            ? h('textarea', {
                class: 'dialogue',
                rows: 22,
                value: dialogue,
                // P7 [human modify] dialogues_1 -> dialogues_2
                oninput: (e) => { state.dialogues[sid] = e.target.value; recomposeScriptIfClean(); save(); },
              })
            : h('p', { class: 'hint' }, 'No dialogue for this scene yet — use “Generate missing … dialogue” above.'),
        h(
          'div',
          { class: 'toolbar' },
          modelButton('Continue this dialogue', () =>
            withBusy('Continue this dialogue', async () => {
              // P8 [tool extract] -> dialogue_prompt_1 + dialogue_1
              const { dialogue_prompt, dialogue: dialogue_1 } = T.extractDialogue({
                dialogue_prompts: state.dialogue_prompts,
                dialogues: state.dialogues,
                dialogue_selection: sid,
              });
              if (!dialogue_prompt) throw new Error('This scene has no dialogue prompt yet');
              // P8 [tool compose] -> dialogue_continuation_prompt_1
              const prompt = T.composeDialogueContinuationPrompt({ dialogue_prompt, dialogue: dialogue_1 });
              // P8 [model expand]~ -> dialogue_2
              const continuation = await model('expand_dialogue', prompt);
              const dialogue_2 = T.appendContinuation(dialogue_1, continuation);
              // P8 [tool modify] dialogues_1 + dialogue_2 -> dialogues_3
              state.dialogues = T.replaceDialogue(state.dialogues, sid, dialogue_2);
              recomposeScriptIfClean();
            }),
          { disabled: dialogue == null || !state.dialogue_prompts[sid] }),
        ),
        promptDetails('Dialogue prompt', state.dialogue_prompts[sid]),
      ),
    ),
  );
}

// ---------- P9 (edit log line) and P10 (edit script) ----------
function viewScript() {
  if (!state.script) return h('div', { class: 'empty' }, 'The full script appears here once every stage has been written.');
  return h(
    'div',
    {},
    h('h2', {}, 'Script'),
    h(
      'label',
      { class: 'field' },
      h('span', {}, 'Log line'),
      // P9 [human modify] log_line_1 -> log_line_2 (used by later regenerations, e.g. P4)
      h('textarea', { rows: 2, value: state.log_line, oninput: (e) => { state.log_line = e.target.value; save(); renderSidebar(); } }),
    ),
    h('p', { class: 'hint' }, 'The edited log line is used by later regenerations (plot from characters) and by “Write script”.'),
    h(
      'div',
      { class: 'toolbar' },
      state.script_edited ? h('span', { class: 'badge warn' }, 'edited by hand') : h('span', { class: 'badge' }, 'follows the stages'),
      state.script_edited
        ? h('button', { onclick: () => { if (confirm('Recompose the script from the stages? Your hand edits will be lost.')) { state.script_edited = false; state.script = T.composeScript(state); save(); render(); } } }, 'Recompose from stages')
        : null,
      h('button', { onclick: downloadScript }, 'Download .txt'),
    ),
    // P10 [human modify] script_1 -> script_2
    h('textarea', { class: 'script', rows: 40, value: state.script, oninput: (e) => { state.script = e.target.value; if (!state.script_edited) { state.script_edited = true; save(); render(); } else save(); } }),
  );
}

function downloadScript() {
  const blob = new Blob([state.script], { type: 'text/plain' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `${(state.title || 'script').replace(/[^\w\- ]+/g, '')}.txt` });
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- wiring ----------
$('#log-line').addEventListener('input', (e) => { state.log_line = e.target.value; save(); });
$('#run-pipeline').addEventListener('click', runPipeline);
$('#reset').addEventListener('click', () => {
  if (!confirm('Discard the whole project?')) return;
  state = EMPTY();
  ui.progress = [];
  save();
  render();
});
$('#export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: 'system-x-project.json' });
  a.click();
});
$('#import').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    state = { ...EMPTY(), ...JSON.parse(await file.text()) };
    save();
    render();
  } catch (err) {
    toast(`Import failed: ${err.message}`);
  }
});

render();
