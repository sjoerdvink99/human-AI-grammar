<script lang="ts">
  // Searchable dataset table (filtered_sentences_1); clicking a row is the human select of process 1.
  import { app, sentenceType, wordCount } from '../lib/store.svelte';
  const LIMIT = 400;
</script>

<div class="bar">
  <input type="search" placeholder="Search sentences…" bind:value={app.filter.search} />
  <span>{app.filtered.length} sentences {app.filtered.length > LIMIT ? `(first ${LIMIT} shown)` : ''}</span>
</div>
<div class="scroll">
  <table>
    <thead><tr><th>Sentence</th><th>Category</th><th>Words</th><th>Type</th></tr></thead>
    <tbody>
      {#each app.filtered.slice(0, LIMIT) as s (s.id)}
        <tr class:sel={s.id === app.selectedId} onclick={() => app.select(s.id)}>
          <td>{s.text}</td>
          <td><span class="sw" style:background={app.categoryColor.get(s.category ?? 'Uncategorized')}></span>{s.category ?? '—'}</td>
          <td>{wordCount(s.text)}</td>
          <td>{sentenceType(s.text)}</td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  .bar { display: flex; gap: 10px; align-items: center; padding: 6px 0; font-size: 12px; color: #666; }
  .bar input { width: 280px; }
  .scroll { overflow: auto; flex: 1; min-height: 0; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { position: sticky; top: 0; background: #f3f4f6; text-align: left; font-weight: 600; padding: 4px 6px; }
  td { padding: 3px 6px; border-bottom: 1px solid #eee; vertical-align: top; }
  td:nth-child(n + 2) { white-space: nowrap; color: #555; }
  tr { cursor: pointer; }
  tr:hover { background: #f5f8fc; }
  tr.sel { background: #fff3cd; }
  .sw { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 5px; }
</style>
