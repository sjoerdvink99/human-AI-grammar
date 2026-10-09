<script lang="ts">
  // Process 7 (Augment with LLM): model_6 generate~ (prompt ideas, triggered by selection)
  // → human specify → model_6 generate~ → process 10.
  import { api } from '../lib/api';
  import { app } from '../lib/store.svelte';
  import Busy from './Busy.svelte';

  let ideas = $state<string[]>([]);   // prompt_ideas_1
  let ideasBusy = $state(false);
  let prompt = $state('');            // llm_prompt_1
  let count = $state(5);              // llm_count_1
  let busy = $state(false);
  let error = $state('');
  const cache = new Map<number, string[]>();

  async function loadIdeas(id: number, force = false) {
    if (!force && cache.has(id)) { ideas = cache.get(id)!; return; }
    ideasBusy = true; ideas = [];
    try {
      const r = await api.ideas(id);
      cache.set(id, r.ideas);
      if (app.selectedId === id) ideas = r.ideas;
    } catch (e) { error = (e as Error).message; } finally { ideasBusy = false; }
  }

  $effect(() => {
    const id = app.selectedId;
    prompt = ''; error = ''; ideas = [];
    if (id != null) loadIdeas(id);
  });

  async function generate() {
    if (app.selectedId == null || !prompt.trim()) return;
    busy = true; error = '';
    const sourceId = app.selectedId;
    try {
      const r = await api.llm(sourceId, prompt, count);
      await app.addRun('llm', sourceId, prompt.trim(), r.sentences);
    } catch (e) { error = (e as Error).message; } finally { busy = false; }
  }
</script>

{#if !app.selected}
  <p class="note">Select a sentence in the plot or table first.</p>
{:else}
  <h4>Prompt ideas <button class="link" disabled={ideasBusy} onclick={() => loadIdeas(app.selectedId!, true)}>↻ regenerate</button></h4>
  {#if ideasBusy}<Busy label="Suggesting ideas" />{/if}
  <div class="ideas">
    {#each ideas as idea}
      <button class="idea" class:on={prompt === idea} onclick={() => (prompt = idea)}>{idea}</button>
    {/each}
  </div>
  <h4>Instruction</h4>
  <textarea rows="3" placeholder="Pick an idea or write your own instruction…" bind:value={prompt}></textarea>
  <div class="go">
    <label>Outputs <input type="number" min="1" max="10" bind:value={count} /></label>
    <button class="primary" disabled={busy || prompt.trim().length < 3} onclick={generate}>Generate</button>
  </div>
  {#if busy}<Busy label="Generating variations" />{/if}
  {#if error}<p class="err">{error}</p>{/if}
{/if}

<style>
  h4 { margin: 10px 0 4px; font-size: 13px; display: flex; justify-content: space-between; }
  .note { font-size: 11px; color: #777; }
  .err { color: #c0392b; font-size: 12px; }
  .link { background: none; border: none; color: #4e79a7; font-size: 11px; cursor: pointer; }
  .ideas { display: flex; flex-direction: column; gap: 3px; }
  .idea { text-align: left; font-size: 12px; background: #eef6f7; border: 1px solid #cfe5e8; border-radius: 3px; padding: 3px 6px; cursor: pointer; }
  .idea.on { background: #00798c; color: white; }
  textarea { width: 100%; box-sizing: border-box; font: inherit; font-size: 13px; }
  .go { display: flex; justify-content: space-between; align-items: center; margin-top: 8px; font-size: 13px; }
  .go input { width: 48px; }
</style>
