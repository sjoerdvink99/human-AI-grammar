import type { NodeType } from './types';

/** Starting logic for nodes the user adds by hand (process 2, human compose). */
export function templateLogic(type: NodeType, dataset?: string): string {
  switch (type) {
    case 'data_loading':
      return `output = load_data(${JSON.stringify(dataset ?? 'buildings.csv')})\n`;
    case 'data_transformation':
      return `# \`input\` is the upstream DataFrame (\`inputs\` lists all of them)\noutput = input.copy()\n`;
    case 'computation':
      return `# \`input\` is the upstream DataFrame\noutput = input.describe().reset_index()\n`;
    case 'vis_vega':
      return JSON.stringify({ mark: 'bar', encoding: { x: { field: 'FIELD', type: 'nominal' }, y: { aggregate: 'count', type: 'quantitative' } } }, null, 2) + '\n';
    case 'vis_map':
      return JSON.stringify({ type: 'urban_map', title: 'Map', view: { pitch: 45, bearing: 0 }, layers: [{ kind: 'points', lat: 'lat', lon: 'lon', radius: 40 }] }, null, 2) + '\n';
  }
}
