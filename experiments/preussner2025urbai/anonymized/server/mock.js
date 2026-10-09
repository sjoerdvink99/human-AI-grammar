// Offline stand-in for callModel (MOCK_MODEL=1): returns schema-shaped output so the UI and
// tests can be exercised without the CLI. Never used unless MOCK_MODEL is set.
export async function mockModel({ prompt, schema }) {
  await new Promise(r => setTimeout(r, 300));
  const props = schema.properties || {};
  if (props.attributes) {
    return { attributes: [
      { facet: 'palette', value: 'warm oranges' }, { facet: 'subject', value: 'main motif' },
      { facet: 'typography', value: 'serif headline' }, { facet: 'mood', value: 'relaxed' },
    ] };
  }
  if (props.svg) {
    const m = prompt.match(/<svg[\s\S]*<\/svg>/);
    const svg = m ? m[0] : '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"></svg>';
    const rm = prompt.match(/x=([\d.]+), y=([\d.]+), width=([\d.]+), height=([\d.]+)/);
    const mark = rm ? `<rect x="${rm[1]}" y="${rm[2]}" width="${rm[3]}" height="${rm[4]}" fill="#d33" opacity="0.4"/>` : '<circle cx="20" cy="20" r="15" fill="#36c"/>';
    return { svg: svg.replace(/<\/svg>\s*$/, mark + '</svg>'), summary: 'Mock edit applied.' };
  }
  if (props.checks) {
    const n = (prompt.match(/^\d+\. \[/gm) || []).length;
    return { checks: Array.from({ length: n }, (_, i) => ({ index: i + 1, verdict: ['preserved', 'changed', 'lost'][i % 3], reason: 'mock verdict' })) };
  }
  if (props.suggestions) return { suggestions: ['Make the headline larger', 'Warm up the background', 'Add more contrast to the motif'] };
  if (props.labels) {
    const ids = [...prompt.matchAll(/\(id ([^,]+),/g)].map(m => m[1]);
    return { labels: ids.map((id, i) => ({ id, label: ['strong fit', 'partial fit', 'poor fit'][i % 3], reason: 'mock label' })) };
  }
  return {};
}
