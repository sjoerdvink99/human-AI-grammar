// tool_3 translate: Vega-Lite spec (formal) -> rendered chart (visual), via vega-embed.
export async function renderChart(container, spec, { height, width } = {}) {
  container.innerHTML = '';
  const s = structuredClone(spec);
  if (height) s.height = height;
  if (width) s.width = width;
  try {
    const result = await window.vegaEmbed(container, s, { actions: false, renderer: 'svg' });
    return result.view;
  } catch (e) {
    container.textContent = `Could not render: ${e.message}`;
    container.classList.add('error');
    return null;
  }
}
