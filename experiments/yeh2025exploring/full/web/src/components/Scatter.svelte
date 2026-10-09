<script lang="ts">
  // tool_2: interactive scatterplot (plot_1) — renders positions_1, composes generated
  // sentences onto it (*_result_plot_1), and hosts the human select steps of processes 1 and 6.
  import { onMount, onDestroy } from 'svelte';
  import { Deck, OrthographicView, type PickingInfo } from '@deck.gl/core';
  import { ScatterplotLayer, LineLayer } from '@deck.gl/layers';
  import { app, METHOD_COLORS, type Generated } from '../lib/store.svelte';
  import type { SentenceDTO } from '../lib/api';

  let container: HTMLDivElement;
  let deck: Deck<OrthographicView> | null = null;
  let dragPoint = $state<[number, number] | null>(null);
  let fittedFor = '';

  function rgb(hex: string, a = 255): [number, number, number, number] {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
  }

  function fitView() {
    if (!deck || !app.dataset.length || !container) return;
    const xs = app.dataset.map((d) => d.x), ys = app.dataset.map((d) => d.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const w = container.clientWidth || 800, h = container.clientHeight || 600;
    const zoom = Math.log2(Math.min(w / ((x1 - x0) || 1), h / ((y1 - y0) || 1)) * 0.85);
    deck.setProps({ initialViewState: { target: [(x0 + x1) / 2, (y0 + y1) / 2, 0], zoom, minZoom: zoom - 3, maxZoom: zoom + 8 } });
  }

  function layers() {
    const sel = app.selected;
    const visibleGenerated = app.curated.filter((g) => g.x != null);
    const filteredIds = app.filteredIds;
    const target = dragPoint ?? (app.interpolationTarget ? [app.interpolationTarget.x, app.interpolationTarget.y] : null);
    const srcPos = new Map(app.dataset.map((d) => [d.id, [d.x, d.y] as [number, number]]));
    const hovered = app.hoveredGeneratedId;
    return [
      new LineLayer<Generated>({
        id: 'generated-links',
        data: visibleGenerated,
        getSourcePosition: (g) => srcPos.get(g.sourceId) ?? [g.x!, g.y!],
        getTargetPosition: (g) => [g.x!, g.y!],
        getColor: (g) => rgb(METHOD_COLORS[g.method], g.id === hovered || g.sourceId === sel?.id ? 160 : 40),
        getWidth: (g) => (g.id === hovered ? 2.5 : 1),
        updateTriggers: { getColor: [hovered, sel?.id], getWidth: [hovered] },
      }),
      new ScatterplotLayer<SentenceDTO>({
        id: 'dataset',
        data: app.dataset,
        pickable: true,
        radiusUnits: 'pixels',
        getPosition: (d) => [d.x, d.y],
        getRadius: (d) => (d.id === sel?.id ? 9 : 4.5),
        getFillColor: (d) => rgb(app.categoryColor.get(d.category ?? 'Uncategorized') ?? '#999999', filteredIds.has(d.id) ? 210 : 25),
        stroked: true,
        lineWidthUnits: 'pixels',
        getLineWidth: (d) => (d.id === sel?.id ? 3 : 0),
        getLineColor: [20, 20, 20, 255],
        updateTriggers: { getRadius: [sel?.id], getLineWidth: [sel?.id], getFillColor: [filteredIds, app.categoryColor] },
      }),
      new ScatterplotLayer<Generated>({
        id: 'generated',
        data: visibleGenerated,
        pickable: true,
        radiusUnits: 'pixels',
        getPosition: (g) => [g.x!, g.y!],
        getRadius: (g) => (g.id === hovered ? 9 : 6),
        getFillColor: (g) => rgb(METHOD_COLORS[g.method]),
        stroked: true,
        lineWidthUnits: 'pixels',
        getLineWidth: 1.5,
        getLineColor: [255, 255, 255, 255],
        updateTriggers: { getRadius: [hovered] },
      }),
      ...(sel && target
        ? [
            new LineLayer({
              id: 'interpolation-target',
              data: [{ s: [sel.x, sel.y], t: target }],
              getSourcePosition: (d: { s: number[] }) => d.s as [number, number],
              getTargetPosition: (d: { t: number[] }) => d.t as [number, number],
              getColor: rgb(METHOD_COLORS.interpolation),
              getWidth: 3,
            }),
            new ScatterplotLayer({
              id: 'interpolation-target-point',
              data: [target],
              radiusUnits: 'pixels',
              getPosition: (d: number[]) => d as [number, number],
              getRadius: 7,
              getFillColor: [255, 255, 255, 255],
              stroked: true,
              lineWidthUnits: 'pixels',
              getLineWidth: 3,
              getLineColor: rgb(METHOD_COLORS.interpolation),
            }),
          ]
        : []),
    ];
  }

  function tooltip({ object, layer }: PickingInfo) {
    if (!object) return null;
    if (layer?.id === 'dataset') {
      const d = object as SentenceDTO;
      return { html: `<div class="tt"><b>${escape(d.category ?? '')}</b><br>${escape(d.text)}</div>` };
    }
    if (layer?.id === 'generated') {
      const g = object as Generated;
      return { html: `<div class="tt"><b>${g.method}</b> from: <i>${escape(g.sourceText)}</i><br>${escape(g.text)}</div>` };
    }
    return null;
  }
  const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

  function finishTarget(coord: number[] | undefined) {
    if (!coord) return;
    app.interpolationTarget = { x: coord[0], y: coord[1] };
    app.drawMode = false;
    dragPoint = null;
  }

  onMount(() => {
    deck = new Deck<OrthographicView>({
      parent: container,
      views: new OrthographicView({ flipY: false }),
      initialViewState: { target: [0, 0, 0], zoom: 3 },
      controller: { doubleClickZoom: false },
      layers: [],
      style: { position: 'absolute', inset: '0' },
      getTooltip: tooltip as never,
      getCursor: ({ isHovering, isDragging }) => (app.drawMode ? 'crosshair' : isDragging ? 'grabbing' : isHovering ? 'pointer' : 'grab'),
      onClick: (info) => {
        if (app.drawMode) return finishTarget(info.coordinate);
        if (info.layer?.id === 'dataset' && info.object) app.select((info.object as SentenceDTO).id); // human select (process 1)
        else if (info.layer?.id === 'generated' && info.object) app.hoveredGeneratedId = (info.object as Generated).id;
      },
      onDragStart: (info) => { if (app.drawMode && info.coordinate) dragPoint = [info.coordinate[0], info.coordinate[1]]; },
      onDrag: (info) => { if (app.drawMode && info.coordinate) dragPoint = [info.coordinate[0], info.coordinate[1]]; },
      onDragEnd: (info) => { if (app.drawMode) finishTarget(info.coordinate ?? dragPoint ?? undefined); },
    });
  });
  onDestroy(() => deck?.finalize());

  $effect(() => {
    const l = layers();
    deck?.setProps({ layers: l, controller: { doubleClickZoom: false, dragPan: !app.drawMode } });
  });
  $effect(() => {
    const key = `${app.datasetName}:${app.dataset.length}`;
    if (deck && app.dataset.length && key !== fittedFor) { fittedFor = key; fitView(); }
  });
</script>

<div class="scatter" bind:this={container}>
  {#if app.drawMode}
    <div class="hint">Drag from anywhere (or click) to place the interpolation target. Esc to cancel.</div>
  {/if}
  <button class="reset" onclick={fitView} title="Reset view">⤢</button>
</div>
<svelte:window onkeydown={(e) => { if (e.key === 'Escape') { app.drawMode = false; dragPoint = null; } }} />

<style>
  .scatter { position: relative; width: 100%; height: 100%; overflow: hidden; background: #fbfbfc; }
  .hint { position: absolute; top: 8px; left: 50%; transform: translateX(-50%); z-index: 2; background: #d1495b; color: white; padding: 4px 10px; border-radius: 4px; font-size: 12px; pointer-events: none; }
  .reset { position: absolute; right: 8px; top: 8px; z-index: 2; }
  :global(.tt) { max-width: 320px; font-size: 12px; line-height: 1.35; }
</style>
