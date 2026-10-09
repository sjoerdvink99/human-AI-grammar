// Desktop control panel. Renders AppState + vr_scene and forwards interactions to the processes.
import { ENVIRONMENTS, type EnvironmentId } from '../shared/types.ts';
import { speechSupported } from './voice.ts';
import { isBusy, type AppState, type Run } from './state.ts';
import type { Engine } from './scene.ts';
import type { Manipulator } from './manipulation.ts';
import type { Processes } from './processes.ts';

export const svgDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const GENAI_STEPS: [string, string][] = [
  ['composing', 'Compose context-aware prompt'],
  ['generating', 'Generate 4 candidate images'],
  ['selecting', 'Pick an image'],
  ['removing_background', 'Remove background'],
  ['reconstructing', 'Reconstruct 3D model'],
  ['placing', 'Place in scene'],
];
const LIBRARY_STEPS: [string, string][] = [
  ['composing', 'Compose context-aware search'],
  ['searching', 'Search 3D model library'],
  ['selecting', 'Pick a model'],
  ['downloading', 'Download model'],
  ['placing', 'Place in scene'],
];

export function phaseLabel(run: Run): string {
  if (run.phase === 'placed') return 'Placed — move, rotate, resize or delete it';
  if (run.phase === 'error') return run.error ?? 'Error';
  const steps = run.kind === 'genai' ? GENAI_STEPS : LIBRARY_STEPS;
  return (steps.find(([k]) => k === run.phase)?.[1] ?? run.phase) + (run.phase === 'selecting' ? '' : '…');
}

function stepper(run: Run): string {
  const steps = run.kind === 'genai' ? GENAI_STEPS : LIBRARY_STEPS;
  const cur = run.phase === 'placed' ? steps.length : steps.findIndex(([k]) => k === run.phase);
  return `<ol class="steps">${steps
    .map(([, label], i) => {
      const cls = run.phase === 'error' && i === cur ? 'err' : i < cur ? 'done' : i === cur ? 'now' : '';
      return `<li class="${cls}">${label}</li>`;
    })
    .join('')}</ol>`;
}

function genaiRun(run: Extract<Run, { kind: 'genai' }>): string {
  const selecting = run.phase === 'selecting';
  const grid = run.augmentedPrompt
    ? `<div class="grid">${run.images
        .map((slot, i) => {
          const chosen = run.image1 && slot.status === 'done' && slot.value.id === run.image1.id;
          if (slot.status === 'pending') return `<div class="tile pending"><span class="spinner"></span></div>`;
          if (slot.status === 'error')
            return `<div class="tile error" title="${esc(slot.error)}">failed<button data-act="regen" data-i="${i}" ${run.phase === 'selecting' || run.phase === 'generating' ? '' : 'disabled'}>retry</button></div>`;
          return `<div class="tile ${chosen ? 'chosen' : ''} ${selecting ? 'pickable' : ''}">
            <img src="${svgDataUrl(slot.value.svg)}" alt="candidate ${i + 1}" ${selecting ? `data-act="pick-image" data-i="${i}"` : ''}/>
            ${selecting ? `<button class="mini" data-act="regen" data-i="${i}" title="Regenerate this candidate">↻</button>` : ''}
          </div>`;
        })
        .join('')}</div>`
    : '';
  const pipeline = run.image1
    ? `<div class="pair">
        <figure><img src="${svgDataUrl(run.image1.svg)}"/><figcaption>image_1 (picked)</figcaption></figure>
        <figure class="checker">${run.image2 ? `<img src="${svgDataUrl(run.image2.svg)}"/>` : '<span class="spinner"></span>'}<figcaption>image_2 (no background)</figcaption></figure>
      </div>`
    : '';
  return `
    ${run.augmentedPrompt ? `<details class="aug" open><summary>Context-aware prompt</summary><p>${esc(run.augmentedPrompt)}</p></details>` : ''}
    ${selecting ? '<p class="hint">Click the image to turn into a 3D model.</p>' : ''}
    ${grid}${pipeline}
    ${run.generatedModel ? `<p class="meta">3D model: <b>${esc(run.generatedModel.name)}</b> · ${run.generatedModel.parts.length} parts · ${run.generatedModel.heightMeters.toFixed(2)} m tall</p>` : ''}`;
}

function libraryRun(run: Extract<Run, { kind: 'library' }>): string {
  const selecting = run.phase === 'selecting';
  return `
    ${run.searchQuery ? `<details class="aug" open><summary>Context-aware search</summary><p>terms: <b>${esc(run.searchQuery.terms.join(', ') || '—')}</b><br/>environment boosts: ${esc(run.searchQuery.boosts.join(', '))}</p></details>` : ''}
    ${run.phase === 'searching' ? `<div class="grid">${'<div class="tile pending"><span class="spinner"></span></div>'.repeat(4)}</div>` : ''}
    ${selecting ? '<p class="hint">Click the model to download and place.</p>' : ''}
    ${run.thumbnails ? `<div class="grid">${run.thumbnails
      .map((t, i) => `<div class="tile ${run.thumbnail?.id === t.id ? 'chosen' : ''} ${selecting ? 'pickable' : ''}">
          <img src="${t.thumbnailUrl}" alt="${esc(t.name)}" ${selecting ? `data-act="pick-thumb" data-i="${i}"` : ''}/>
          <span class="cap">${esc(t.name)}</span></div>`)
      .join('')}</div><p class="meta">Models from Poly Haven (CC0)</p>` : ''}`;
}

export function mountUI(root: HTMLElement, engine: Engine, manip: Manipulator, proc: Processes) {
  root.innerHTML = `
    <h1>System X <small>create objects in VR by asking</small></h1>
    <section><h2>Environment</h2><div class="chips" id="envs">${Object.entries(ENVIRONMENTS)
      .map(([id, e]) => `<button data-env="${id}">${e.label}</button>`).join('')}</div></section>
    <section><h2>Request</h2>
      <div class="prompt-row">
        <textarea id="prompt" rows="2" placeholder="e.g. a reading lamp with a green shade"></textarea>
        <button id="mic" title="${speechSupported ? 'Dictate your request' : 'Speech recognition not supported in this browser'}" ${speechSupported ? '' : 'disabled'}>🎤</button>
      </div>
      <div id="voice" class="meta"></div>
      <div class="modes">
        <button id="go-genai" class="primary">✨ Generate (GenAI)</button>
        <button id="go-library" class="primary alt">📚 Find in library</button>
      </div>
    </section>
    <section id="run-section"><h2>Current request <button id="cancel" class="link">cancel</button></h2><div id="run"></div></section>
    <section><h2>Scene objects</h2><div id="objects"></div><div id="manip"></div></section>
    <section><h2>Earlier requests</h2><div id="history" class="meta"></div></section>
    <p class="meta help">Desktop: drag to look around, click an object to select it; W/E/R = move/rotate/resize, Del = delete.<br/>
    VR: point and pull the trigger on the floating panel; trigger on an object grabs it (move/rotate with your hand), thumbstick ↑↓ resizes, ←→ spins, A/X deletes.</p>`;

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
  const promptEl = $<HTMLTextAreaElement>('#prompt');
  promptEl.addEventListener('input', () => proc.setPrompt(promptEl.value));
  promptEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); proc.runGenAI(); }
  });
  $('#mic').addEventListener('click', () => proc.toggleVoice());
  $('#go-genai').addEventListener('click', () => proc.runGenAI());
  $('#go-library').addEventListener('click', () => proc.runLibrary());
  $('#cancel').addEventListener('click', () => proc.cancel());
  $('#envs').addEventListener('click', (e) => {
    const id = (e.target as HTMLElement).dataset.env as EnvironmentId | undefined;
    if (id) engine.setEnvironment(id);
  });
  root.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!t) return;
    const i = Number(t.dataset.i);
    const run = proc.store.state.run;
    switch (t.dataset.act) {
      case 'pick-image': proc.selectImage(i); break;
      case 'pick-thumb': proc.selectThumbnail(i); break;
      case 'regen': if (run?.kind === 'genai') proc.generateCandidate(run, i); break;
      case 'select-obj': manip.select(engine.objects.find((o) => o.uid === t.dataset.uid) ?? null); break;
      case 'delete-obj': engine.remove(t.dataset.uid!); break;
      case 'mode': manip.setMode(t.dataset.mode as 'translate'); break;
      case 'delete-selected': manip.deleteSelected(); break;
    }
  });

  const renderScene = () => {
    $('#objects').innerHTML = engine.objects.length
      ? `<ul class="objs">${engine.objects
          .map((o) => `<li class="${manip.selected === o ? 'sel' : ''}"><span data-act="select-obj" data-uid="${o.uid}">
              <i class="badge ${o.origin}">${o.origin === 'genai' ? 'GenAI' : 'Library'}</i> ${esc(o.name)}</span>
              <button class="link" data-act="delete-obj" data-uid="${o.uid}">delete</button></li>`).join('')}</ul>`
      : '<p class="meta">Nothing placed yet.</p>';
    $('#manip').innerHTML = manip.selected
      ? `<div class="chips">${(['translate', 'rotate', 'scale'] as const)
          .map((m) => `<button data-act="mode" data-mode="${m}" class="${manip.mode === m ? 'on' : ''}">${{ translate: 'Move', rotate: 'Rotate', scale: 'Resize' }[m]}</button>`)
          .join('')}<button data-act="delete-selected" class="danger">Delete</button></div>`
      : '';
    root.querySelectorAll<HTMLButtonElement>('#envs button').forEach((b) => b.classList.toggle('on', b.dataset.env === engine.environment));
  };
  engine.onChange(renderScene);
  manip.onChange(renderScene);
  renderScene();

  return (s: AppState) => {
    if (document.activeElement !== promptEl && promptEl.value !== s.prompt) promptEl.value = s.prompt;
    if (s.voice.listening && s.voice.interim) promptEl.value = s.voice.interim;
    $('#mic').classList.toggle('rec', s.voice.listening);
    $('#voice').textContent = s.voice.error ?? (s.voice.listening ? 'Listening… speak your request' : '');
    const busy = isBusy(s.run);
    $<HTMLButtonElement>('#go-genai').disabled = busy || !s.prompt.trim();
    $<HTMLButtonElement>('#go-library').disabled = busy || !s.prompt.trim();
    $('#cancel').hidden = !busy && s.run?.phase !== 'selecting';
    const run = s.run;
    $('#run').innerHTML = run
      ? `<p class="run-title"><b>${run.kind === 'genai' ? 'GenAI' : 'Library'}:</b> “${esc(run.prompt)}” <i>in ${ENVIRONMENTS[run.environment].label}</i></p>
         ${stepper(run)}<p class="status ${run.phase}">${esc(phaseLabel(run))}</p>
         ${run.kind === 'genai' ? genaiRun(run) : libraryRun(run)}`
      : '<p class="meta">Type or dictate a request, then choose Generate or Find in library.</p>';
    $('#history').innerHTML = s.history.length
      ? `<ul>${s.history.map((r) => `<li>${r.kind === 'genai' ? '✨' : '📚'} “${esc(r.prompt)}” — ${esc(r.phase === 'placed' ? (r.kind === 'genai' ? r.generatedModel?.name : r.retrievedModel?.name) ?? 'placed' : r.phase)}</li>`).join('')}</ul>`
      : 'None yet.';
    renderScene();
  };
}
