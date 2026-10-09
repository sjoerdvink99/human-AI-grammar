<script lang="ts">
  // Process 6 (Augment by Interpolation): human select (draw on plot) → tool_4 match →
  // human specify → [server] model_1, tool_5 interpolate, model_5, model_6 modify~ → process 9.
  import { api, type Inversion } from '../lib/api';
  import { app } from '../lib/store.svelte';
  import Busy from './Busy.svelte';

  let suggestions = $state<{ id: number; text: string }[]>([]); // endpoint_suggestions_1
  let chosen = $state<string>('');                                // endpoint_sentence_1
  let custom = $state('');
  let count = $state(4);                                          // interpolation_count_1
  let busy = $state(false);
  let error = $state('');
  let decoded = $state<Inversion[]>([]);

  $effect(() => {
    app.selectedId; // reset when the source sentence changes
    suggestions = []; chosen = ''; custom = ''; decoded = []; error = '';
  });
  $effect(() => {
    const t = app.interpolationTarget, id = app.selectedId;
    if (!t || id == null) return;
    api.endpoints(id, t.x, t.y).then((r) => { suggestions = r.suggestions; chosen = r.suggestions[0]?.text ?? ''; }).catch((e) => (error = e.message));
  });

  const endpoint = $derived(custom.trim() || chosen);

  async function generate() {
    if (app.selectedId == null || !endpoint) return;
    busy = true; error = '';
    const sourceId = app.selectedId;
    try {
      const res = await api.interpolate(sourceId, endpoint, count);
      decoded = res.inverted;
      await app.addRun('interpolation', sourceId, `→ ${endpoint}`, res.sentences.map((s) => s.text));
    } catch (e) { error = (e as Error).message; } finally { busy = false; }
  }
</script>

{#if !app.selected}
  <p class="note">Select a sentence in the plot or table first.</p>
{:else}
  <button class:active={app.drawMode} onclick={() => (app.drawMode = !app.drawMode)}>
    {app.drawMode ? 'Drawing… (click/drag on plot)' : app.interpolationTarget ? 'Redraw target' : '✎ Draw toward a region'}
  </button>
  {#if suggestions.length}
    <h4>Nearby endpoint suggestions</h4>
    <ul>
      {#each suggestions as s (s.id)}
        <li><label><input type="radio" name="endpoint" value={s.text} bind:group={chosen} disabled={!!custom.trim()} /> {s.text}</label></li>
      {/each}
    </ul>
  {/if}
  <h4>{suggestions.length ? 'Or enter your own endpoint' : 'Endpoint sentence'}</h4>
  <textarea rows="2" placeholder="Type an endpoint sentence…" bind:value={custom}></textarea>

  <div class="go">
    <label>Steps <input type="number" min="1" max="10" bind:value={count} /></label>
    <button class="primary" disabled={busy || !endpoint} onclick={generate}>Interpolate</button>
  </div>
  {#if busy}<Busy label="Interpolating embeddings and decoding {count} points" />{/if}
  {#if error}<p class="err">{error}</p>{/if}
  {#if decoded.length}
    <details><summary class="note">Raw decoded sentences</summary>
      <ol class="note">{#each decoded as d}<li>{d.text} <small>(cos {d.cosine.toFixed(2)})</small></li>{/each}</ol>
    </details>
  {/if}
{/if}

<style>
  h4 { margin: 10px 0 4px; font-size: 13px; }
  ul { list-style: none; padding: 0; margin: 0; font-size: 12px; }
  li label { display: flex; gap: 6px; padding: 2px 0; cursor: pointer; }
  .note { font-size: 11px; color: #777; }
  .err { color: #c0392b; font-size: 12px; }
  textarea { width: 100%; box-sizing: border-box; font: inherit; font-size: 13px; }
  button.active { background: #d1495b; color: white; }
  .go { display: flex; justify-content: space-between; align-items: center; margin-top: 10px; font-size: 13px; }
  .go input { width: 48px; }
</style>
