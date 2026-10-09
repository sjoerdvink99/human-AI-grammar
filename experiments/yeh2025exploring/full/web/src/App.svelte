<script lang="ts">
  import { onMount } from 'svelte';
  import { api } from './lib/api';
  import { app, METHOD_COLORS, METHOD_NAMES, type Method } from './lib/store.svelte';
  import { parseDataset } from './lib/parse';
  import Scatter from './components/Scatter.svelte';
  import Filters from './components/Filters.svelte';
  import DataTable from './components/DataTable.svelte';
  import ConceptPanel from './components/ConceptPanel.svelte';
  import InterpolationPanel from './components/InterpolationPanel.svelte';
  import LLMPanel from './components/LLMPanel.svelte';
  import GeneratedTable from './components/GeneratedTable.svelte';
  import Busy from './components/Busy.svelte';

  let bottomTab = $state<'dataset' | 'results' | 'history'>('dataset');
  const methods: Method[] = ['concepts', 'interpolation', 'llm'];

  onMount(() => app.init());

  async function upload(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    const rows = parseDataset(file.name, await file.text());
    await app.load(() => api.loadDataset(file.name, rows));
    (e.currentTarget as HTMLInputElement).value = '';
  }

  const latestResults = $derived(app.generated.filter((g) => g.runId === app.latestRunId[app.activeMethod]));
  // switch to results when a new run arrives
  let lastSeen = Date.now();
  $effect(() => {
    const newest = app.runs[0]?.createdAt ?? 0;
    if (newest > lastSeen) { bottomTab = 'results'; lastSeen = newest; }
  });
</script>

<div class="layout">
  <header>
    <h1>System X</h1>
    <span class="ds">{app.datasetName || 'No dataset loaded'}{app.dataset.length ? ` · ${app.dataset.length} sentences` : ''}</span>
    <div class="spacer"></div>
    {#if app.embeddingBackend === 'hashing'}<span class="warn" title="The sentence-transformer model could not be loaded">fallback embeddings</span>{/if}
    <button onclick={() => app.load(api.loadSample)} disabled={app.loading}>Load sample dataset</button>
    <label class="upload">Upload CSV / TXT<input type="file" accept=".csv,.txt" onchange={upload} disabled={app.loading} /></label>
  </header>

  {#if app.error}<div class="error" role="alert">{app.error} <button onclick={() => (app.error = '')}>×</button></div>{/if}

  {#if !app.dataset.length}
    <div class="empty">
      {#if app.loading}
        <Busy label="Embedding and projecting the dataset" />
      {:else}
        <h2>Explore and augment a text dataset</h2>
        <p>Load the sample dataset or upload a CSV (a <code>text</code> column and optional <code>category</code> column) or a TXT file with one sentence per line.</p>
        <button class="primary" onclick={() => app.load(api.loadSample)}>Load sample dataset</button>
      {/if}
    </div>
  {:else}
    <aside class="left"><Filters /></aside>

    <main>
      <div class="plot"><Scatter /></div>
      <div class="legend">
        <span>Generated:</span>
        {#each methods as m}<span><i style:background={METHOD_COLORS[m]}></i>{METHOD_NAMES[m]} ({app.curated.filter((g) => g.method === m).length})</span>{/each}
        {#if app.loading}<Busy label="Loading dataset" />{/if}
      </div>
      <div class="bottom">
        <nav class="tabs">
          <button class:on={bottomTab === 'dataset'} onclick={() => (bottomTab = 'dataset')}>Dataset</button>
          <button class:on={bottomTab === 'results'} onclick={() => (bottomTab = 'results')}>Results · {METHOD_NAMES[app.activeMethod]}</button>
          <button class:on={bottomTab === 'history'} onclick={() => (bottomTab = 'history')}>History ({app.runs.length} runs)</button>
        </nav>
        <div class="pane">
          {#if bottomTab === 'dataset'}<DataTable />
          {:else if bottomTab === 'results'}<GeneratedTable items={latestResults} showSource={false} emptyText="No {METHOD_NAMES[app.activeMethod]} results yet." />
          {:else}<GeneratedTable items={app.generated} emptyText="Nothing generated yet." />{/if}
        </div>
      </div>
    </main>

    <aside class="right">
      <section class="selected">
        <h3>Selected sentence</h3>
        {#if app.selected}
          <p class="sent">{app.selected.text}</p>
          <small><span class="sw" style:background={app.categoryColor.get(app.selected.category ?? 'Uncategorized')}></span>{app.selected.category ?? '—'}</small>
          <button class="link" onclick={() => app.select(null)}>clear</button>
        {:else}
          <p class="note">Click a point in the plot or a row in the table.</p>
        {/if}
      </section>
      <nav class="tabs method">
        {#each methods as m}
          <button class:on={app.activeMethod === m} style:--c={METHOD_COLORS[m]} onclick={() => { app.activeMethod = m; app.drawMode = false; }}>{METHOD_NAMES[m]}</button>
        {/each}
      </nav>
      <div class="panel">
        {#if app.activeMethod === 'concepts'}<ConceptPanel />
        {:else if app.activeMethod === 'interpolation'}<InterpolationPanel />
        {:else}<LLMPanel />{/if}
      </div>
    </aside>
  {/if}
</div>

<style>
  .layout { display: grid; grid-template-columns: 240px 1fr 340px; grid-template-rows: auto auto 1fr; height: 100vh; }
  header { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; padding: 8px 14px; border-bottom: 1px solid #e3e3e3; background: #fafafa; }
  h1 { font-size: 16px; margin: 0; }
  .ds { color: #666; font-size: 13px; }
  .spacer { flex: 1; }
  .warn { font-size: 11px; color: #a15c00; background: #fff3cd; padding: 2px 6px; border-radius: 3px; }
  .upload { font-size: 13px; padding: 3px 10px; border: 1px solid #ccc; border-radius: 4px; cursor: pointer; background: white; }
  .upload input { display: none; }
  .error { grid-column: 1 / -1; background: #fdecea; color: #a12b1f; padding: 6px 14px; font-size: 13px; }
  .error button { border: none; background: none; }
  .empty { grid-column: 1 / -1; grid-row: 3; padding: 60px; text-align: center; color: #555; }
  .left { grid-row: 3; border-right: 1px solid #e3e3e3; padding: 12px; overflow: auto; }
  main { grid-row: 3; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .plot { flex: 1 1 55%; min-height: 200px; position: relative; }
  .legend { display: flex; gap: 14px; align-items: center; font-size: 12px; color: #555; padding: 4px 10px; border-top: 1px solid #eee; }
  .legend i { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 4px; border: 1px solid white; outline: 1px solid #ccc; }
  .bottom { flex: 0 0 38%; display: flex; flex-direction: column; border-top: 1px solid #e3e3e3; min-height: 0; padding: 0 10px 6px; }
  .pane { flex: 1; display: flex; flex-direction: column; min-height: 0; }
  .tabs { display: flex; gap: 2px; padding-top: 6px; }
  .tabs button { border: none; border-bottom: 2px solid transparent; border-radius: 0; background: none; color: #666; }
  .tabs button.on { border-bottom-color: #2f5d8a; color: #222; font-weight: 600; }
  .right { grid-row: 3; border-left: 1px solid #e3e3e3; padding: 12px; overflow: auto; display: flex; flex-direction: column; }
  .right h3 { font-size: 12px; text-transform: uppercase; color: #555; margin: 0 0 4px; letter-spacing: 0.04em; }
  .selected { padding-bottom: 8px; border-bottom: 1px solid #eee; }
  .sent { font-size: 14px; margin: 4px 0; background: #fff8e1; padding: 6px 8px; border-radius: 4px; }
  .sw { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 4px; }
  .note { font-size: 12px; color: #777; }
  .link { background: none; border: none; color: #4e79a7; font-size: 11px; }
  .tabs.method button.on { border-bottom-color: var(--c); color: var(--c); }
  .panel { padding-top: 8px; }
</style>
