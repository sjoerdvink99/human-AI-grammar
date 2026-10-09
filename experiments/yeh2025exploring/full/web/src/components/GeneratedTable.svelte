<script lang="ts">
  // Processes 8–10: searchable results / history tables; human modify (edit, delete) → curated_*_sentences_1.
  import { app, METHOD_COLORS, METHOD_NAMES, type Generated, type Method } from '../lib/store.svelte';

  let { items, showSource = true, emptyText }: { items: Generated[]; showSource?: boolean; emptyText: string } = $props();
  let search = $state('');
  let methodFilter = $state<Method | 'all'>('all');
  let showDeleted = $state(false);
  let editing = $state<string | null>(null);
  let draft = $state('');

  const rows = $derived(
    items.filter((g) =>
      (showDeleted || !g.deleted) &&
      (methodFilter === 'all' || g.method === methodFilter) &&
      (!search.trim() || `${g.text} ${g.sourceText} ${g.params}`.toLowerCase().includes(search.toLowerCase())),
    ),
  );

  function startEdit(g: Generated) { editing = g.id; draft = g.text; }
  async function save(g: Generated) { const t = draft; editing = null; if (t.trim() && t !== g.text) await app.editGenerated(g.id, t); }

  function download() {
    const cur = rows.filter((g) => !g.deleted);
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const csv = ['text,method,source,params', ...cur.map((g) => [g.text, g.method, g.sourceText, g.params].map(esc).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `curated-sentences.csv`;
    a.click();
  }
</script>

<div class="bar">
  <input type="search" placeholder="Search generated…" bind:value={search} />
  {#if showSource}
    <select bind:value={methodFilter}>
      <option value="all">All methods</option>
      {#each Object.entries(METHOD_NAMES) as [k, v]}<option value={k}>{v}</option>{/each}
    </select>
  {/if}
  <label><input type="checkbox" bind:checked={showDeleted} /> show deleted</label>
  <span>{rows.filter((r) => !r.deleted).length} kept</span>
  <button class="dl" onclick={download} disabled={!rows.length}>Download CSV</button>
</div>
<div class="scroll">
  {#if !rows.length}
    <p class="empty">{emptyText}</p>
  {:else}
    <table>
      <thead><tr><th></th><th>Generated sentence</th>{#if showSource}<th>Source</th>{/if}<th>Settings</th><th></th></tr></thead>
      <tbody>
        {#each rows as g (g.id)}
          <tr class:deleted={g.deleted} class:hov={app.hoveredGeneratedId === g.id}
              onmouseenter={() => (app.hoveredGeneratedId = g.id)} onmouseleave={() => (app.hoveredGeneratedId = null)}>
            <td><span class="dot" style:background={METHOD_COLORS[g.method]} title={METHOD_NAMES[g.method]}></span></td>
            <td class="text">
              {#if editing === g.id}
                <!-- svelte-ignore a11y_autofocus -->
                <input class="edit" bind:value={draft} autofocus
                  onkeydown={(e) => { if (e.key === 'Enter') save(g); if (e.key === 'Escape') editing = null; }} onblur={() => save(g)} />
              {:else}
                <span ondblclick={() => startEdit(g)} role="textbox" tabindex="-1">{g.text}</span>
                {#if g.edited}<small class="tag" title="Originally: {g.originalText}">edited</small>{/if}
                {#if g.x == null}<small class="tag">projecting…</small>{/if}
              {/if}
            </td>
            {#if showSource}<td class="src">{g.sourceText}</td>{/if}
            <td class="params">{g.params}</td>
            <td class="actions">
              {#if g.deleted}
                <button onclick={() => app.setDeleted(g.id, false)}>restore</button>
              {:else}
                <button onclick={() => startEdit(g)} title="Edit">✎</button>
                <button onclick={() => app.setDeleted(g.id, true)} title="Delete">🗑</button>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</div>

<style>
  .bar { display: flex; gap: 10px; align-items: center; padding: 6px 0; font-size: 12px; color: #666; }
  .bar input[type='search'] { width: 240px; }
  .dl { margin-left: auto; }
  .scroll { overflow: auto; flex: 1; min-height: 0; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { position: sticky; top: 0; background: #f3f4f6; text-align: left; font-weight: 600; padding: 4px 6px; z-index: 1; }
  td { padding: 3px 6px; border-bottom: 1px solid #eee; vertical-align: top; }
  tr.hov { background: #f5f8fc; }
  tr.deleted .text { text-decoration: line-through; color: #aaa; }
  .dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; }
  .src, .params { color: #777; font-size: 12px; max-width: 260px; }
  .actions { white-space: nowrap; }
  .actions button { border: none; background: none; cursor: pointer; font-size: 13px; }
  .edit { width: 100%; font: inherit; }
  .tag { margin-left: 6px; font-size: 10px; color: #999; border: 1px solid #ddd; border-radius: 3px; padding: 0 3px; }
  .empty { color: #999; font-size: 13px; padding: 12px; }
</style>
