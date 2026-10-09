<script lang="ts">
  // Process 5 (Augment with Concepts): tool_4 match → human specify → [server] tool_5 modify,
  // model_5 translate, model_6 modify~ → process 8 (embed, project, compose, curate).
  import { api, type SuggestedConcept, type ConceptDTO, type Inversion } from '../lib/api';
  import { app } from '../lib/store.svelte';
  import Busy from './Busy.svelte';

  let suggested = $state<SuggestedConcept[]>([]);          // suggested_concepts_1
  let allConcepts = $state<ConceptDTO[]>([]);
  let settings = $state<{ id: number; label: string; weight: number }[]>([]); // concept_settings_1
  let count = $state(3);                                     // concept_count_1
  let busy = $state(false);
  let error = $state('');
  let lastInversion = $state<Inversion | null>(null);
  let browse = $state('');

  const ready = $derived(app.conceptStatus.phase === 'ready');

  $effect(() => {
    const id = app.selectedId;
    settings = []; suggested = []; lastInversion = null; error = '';
    if (id == null || !ready) return;
    api.suggestConcepts(id).then((r) => { if (app.selectedId === id) suggested = r.suggested; }).catch((e) => (error = e.message));
  });
  $effect(() => {
    if (ready) api.concepts().then((r) => (allConcepts = r.concepts));
  });

  function toggle(c: { id: number; label: string }, defaultWeight: number) {
    settings = settings.some((s) => s.id === c.id) ? settings.filter((s) => s.id !== c.id) : [...settings, { id: c.id, label: c.label, weight: defaultWeight }];
  }
  const isOn = (id: number) => settings.some((s) => s.id === id);
  const browseResults = $derived(
    browse.trim() ? allConcepts.filter((c) => c.label.includes(browse.toLowerCase()) || c.examples.some((e) => e.toLowerCase().includes(browse.toLowerCase()))).slice(0, 8) : [],
  );
  const maxAct = $derived(Math.max(1e-6, ...suggested.map((s) => s.activation)));

  async function generate() {
    if (app.selectedId == null) return;
    busy = true; error = '';
    const sourceId = app.selectedId;
    try {
      const res = await api.augmentConcepts(sourceId, settings.map(({ id, weight }) => ({ id, weight })), count);
      lastInversion = res.inverted;
      const params = settings.map((s) => `${s.weight > 0 ? '+' : ''}${s.weight} ${s.label}`).join(', ');
      await app.addRun('concepts', sourceId, params, res.sentences);
    } catch (e) { error = (e as Error).message; } finally { busy = false; }
  }
</script>

{#if !ready}
  <div class="status">
    {#if app.conceptStatus.phase === 'error'}
      <p class="err">Concept preparation failed: {app.conceptStatus.info}</p>
    {:else}
      <Busy label="Preparing semantic concepts — {app.conceptStatus.phase}" />
      {#if app.conceptStatus.phase === 'training'}<progress value={app.conceptStatus.progress}></progress><small>{app.conceptStatus.info}</small>{/if}
      <p class="note">A gated sparse autoencoder is trained on reference sentence embeddings, and each learned concept is described by the language model.</p>
    {/if}
  </div>
{:else if !app.selected}
  <p class="note">Select a sentence in the plot or table to see suggested concepts.</p>
{:else}
  <h4>Suggested concepts</h4>
  <p class="note">Present in the sentence (default −1 to reduce) and related directions (default +1 to add).</p>
  <ul class="concepts">
    {#each suggested as c (c.id)}
      <li class:on={isOn(c.id)}>
        <label title={c.examples.join('\n')}>
          <input type="checkbox" checked={isOn(c.id)} onchange={() => toggle(c, c.reason === 'present' ? -1 : 1)} />
          <span class="lbl">{c.label}</span>
          {#if c.reason === 'present'}<span class="bar" style:width="{(c.activation / maxAct) * 40}px" title="activation {c.activation.toFixed(2)}"></span>{:else}<span class="tag">related</span>{/if}
        </label>
      </li>
    {/each}
  </ul>
  <input type="search" placeholder="Find another concept…" bind:value={browse} />
  {#each browseResults as c (c.id)}
    <button class="pick" onclick={() => { toggle(c, 1); browse = ''; }} title={c.examples.join('\n')}>+ {c.label}</button>
  {/each}

  {#if settings.length}
    <h4>Weights</h4>
    {#each settings as s (s.id)}
      <div class="weight">
        <span class="lbl">{s.label}</span>
        <input type="range" min="-2" max="2" step="0.25" bind:value={s.weight} />
        <span class="w" class:neg={s.weight < 0}>{s.weight > 0 ? '+' : ''}{s.weight}</span>
        <button class="x" onclick={() => toggle(s, 0)}>×</button>
      </div>
    {/each}
  {/if}

  <div class="go">
    <label>Outputs <input type="number" min="1" max="10" bind:value={count} /></label>
    <button class="primary" disabled={busy || !settings.length || settings.some((s) => s.weight === 0)} onclick={generate}>Generate</button>
  </div>
  {#if busy}<Busy label="Editing embedding, inverting and correcting" />{/if}
  {#if error}<p class="err">{error}</p>{/if}
  {#if lastInversion}<p class="note">Decoded from edited embedding (cos {lastInversion.cosine.toFixed(2)}): <i>{lastInversion.text}</i></p>{/if}
{/if}

<style>
  h4 { margin: 10px 0 4px; font-size: 13px; }
  .note { font-size: 11px; color: #777; margin: 4px 0; }
  .err { color: #c0392b; font-size: 12px; }
  .status progress { width: 100%; }
  .concepts { list-style: none; padding: 0; margin: 0 0 6px; }
  .concepts li { font-size: 13px; padding: 2px 0; }
  .concepts li.on .lbl { font-weight: 600; }
  .concepts label { display: flex; align-items: center; gap: 6px; cursor: pointer; }
  .bar { height: 6px; background: #7b2cbf; border-radius: 3px; margin-left: auto; }
  .tag { margin-left: auto; font-size: 10px; color: #999; }
  .pick { display: block; margin-top: 2px; font-size: 12px; background: #f5f0fa; border: 1px solid #e0d0ef; border-radius: 3px; cursor: pointer; text-align: left; width: 100%; }
  .weight { display: grid; grid-template-columns: 1fr 90px 34px 18px; align-items: center; gap: 4px; font-size: 12px; }
  .weight .lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .w { text-align: right; color: #2a7a2a; font-variant-numeric: tabular-nums; }
  .w.neg { color: #c0392b; }
  .x { border: none; background: none; cursor: pointer; color: #999; }
  .go { display: flex; justify-content: space-between; align-items: center; margin-top: 10px; font-size: 13px; }
  .go input { width: 48px; }
  input[type='search'] { width: 100%; box-sizing: border-box; }
</style>
