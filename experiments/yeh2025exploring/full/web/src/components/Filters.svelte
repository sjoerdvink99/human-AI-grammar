<script lang="ts">
  // Process 3, human specify → filter_1 (category, length, sentence-type)
  import { app, sentenceType, wordCount, type SentenceType } from '../lib/store.svelte';

  const counts = $derived.by(() => {
    const m = new Map<string, number>();
    for (const s of app.dataset) m.set(s.category ?? 'Uncategorized', (m.get(s.category ?? 'Uncategorized') ?? 0) + 1);
    return m;
  });
  const typeCounts = $derived.by(() => {
    const m: Record<SentenceType, number> = { statement: 0, question: 0, exclamation: 0 };
    for (const s of app.dataset) m[sentenceType(s.text)]++;
    return m;
  });
  const lengthHist = $derived.by(() => {
    const max = app.maxWordsInData;
    const bins = Array(Math.min(20, max)).fill(0);
    for (const s of app.dataset) bins[Math.min(bins.length - 1, Math.floor(((wordCount(s.text) - 1) / max) * bins.length))]++;
    return bins as number[];
  });
  const histMax = $derived(Math.max(1, ...lengthHist));

  function toggleCategory(c: string) {
    const cur = app.filter.categories ?? [...app.categories];
    const next = cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c];
    app.filter.categories = next.length === app.categories.length ? null : next;
  }
  function only(c: string) { app.filter.categories = [c]; }
  function toggleType(t: SentenceType) {
    app.filter.types = app.filter.types.includes(t) ? app.filter.types.filter((x) => x !== t) : [...app.filter.types, t];
  }
  const maxW = $derived(Math.min(app.filter.maxWords, app.maxWordsInData));
</script>

<section>
  <h3>Categories {#if app.categorizing}<span class="busy">clustering & naming…</span>{/if}</h3>
  {#if !app.hasCategories && !app.categorizing && app.dataset.length}
    <p class="note">No categories in the upload — assigned by clustering and named by the language model.</p>
  {/if}
  <ul class="cats">
    {#each app.categories as c}
      <li>
        <label>
          <input type="checkbox" checked={app.filter.categories === null || app.filter.categories.includes(c)} onchange={() => toggleCategory(c)} />
          <span class="sw" style:background={app.categoryColor.get(c)}></span>
          <span class="name">{c}</span>
          <span class="count">{counts.get(c)}</span>
        </label>
        <button class="link" onclick={() => only(c)} title="Show only this category">only</button>
      </li>
    {/each}
  </ul>
  {#if app.filter.categories !== null}<button class="link" onclick={() => (app.filter.categories = null)}>show all</button>{/if}
</section>

<section>
  <h3>Length (words)</h3>
  <div class="hist">
    {#each lengthHist as b, i}
      {@const lo = Math.floor((i / lengthHist.length) * app.maxWordsInData) + 1}
      <div class="bar" class:off={lo < app.filter.minWords || lo > maxW} style:height="{(b / histMax) * 100}%" title="{b} sentences"></div>
    {/each}
  </div>
  <div class="range">
    <label>min <input type="number" min="0" max={app.maxWordsInData} bind:value={app.filter.minWords} /></label>
    <label>max <input type="number" min="0" max={app.maxWordsInData} value={maxW} oninput={(e) => (app.filter.maxWords = Number(e.currentTarget.value) || 999)} /></label>
  </div>
</section>

<section>
  <h3>Sentence type</h3>
  {#each ['statement', 'question', 'exclamation'] as const as t}
    <label class="type"><input type="checkbox" checked={app.filter.types.includes(t)} onchange={() => toggleType(t)} /> {t} <span class="count">{typeCounts[t]}</span></label>
  {/each}
</section>

<p class="summary">{app.filtered.length} of {app.dataset.length} sentences shown</p>

<style>
  section { margin-bottom: 16px; }
  h3 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: #555; margin: 0 0 6px; }
  .busy { text-transform: none; color: #b07aa1; font-weight: normal; margin-left: 4px; }
  .note { font-size: 11px; color: #777; margin: 0 0 6px; }
  .cats { list-style: none; padding: 0; margin: 0; }
  .cats li { display: flex; align-items: center; justify-content: space-between; font-size: 13px; padding: 1px 0; }
  .cats label { display: flex; align-items: center; gap: 5px; flex: 1; min-width: 0; cursor: pointer; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sw { width: 10px; height: 10px; border-radius: 50%; flex: none; }
  .count { color: #999; font-size: 11px; margin-left: auto; }
  .link { background: none; border: none; color: #4e79a7; font-size: 11px; cursor: pointer; padding: 0 2px; }
  .cats li .link { visibility: hidden; }
  .cats li:hover .link { visibility: visible; }
  .hist { display: flex; align-items: flex-end; gap: 1px; height: 36px; margin-bottom: 4px; }
  .bar { flex: 1; background: #4e79a7; min-height: 1px; }
  .bar.off { background: #ccc; }
  .range { display: flex; gap: 8px; font-size: 12px; }
  .range input { width: 48px; }
  .type { display: flex; align-items: center; gap: 5px; font-size: 13px; }
  .summary { font-size: 12px; color: #555; }
</style>
