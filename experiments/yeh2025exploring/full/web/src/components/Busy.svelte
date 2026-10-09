<script lang="ts">
  // Loading state for generative (~) steps, with elapsed time.
  import { onDestroy } from 'svelte';
  let { label }: { label: string } = $props();
  let seconds = $state(0);
  const t = setInterval(() => seconds++, 1000);
  onDestroy(() => clearInterval(t));
</script>

<div class="busy"><span class="spin"></span>{label}… <small>{seconds}s</small></div>

<style>
  .busy { display: flex; align-items: center; gap: 6px; font-size: 12px; color: #555; margin: 6px 0; }
  .spin { width: 12px; height: 12px; border: 2px solid #ccc; border-top-color: #4e79a7; border-radius: 50%; animation: s 0.8s linear infinite; }
  small { color: #999; }
  @keyframes s { to { transform: rotate(360deg); } }
</style>
