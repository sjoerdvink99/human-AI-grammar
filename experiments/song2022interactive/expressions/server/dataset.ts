import type { Graph, GraphNode, Edge } from '../shared/types';

/**
 * (graph_database_1: artifact graph)* — the design supplies no data, so we synthesise a
 * reproducible database of image "scene graphs": an image is a 6x6 grid of cells; each cell gets a
 * semantic label; connected cells with the same label form a region (node); regions that touch
 * are linked (edge). Node attribute `area` = fraction of the image the region covers.
 */
const GRID = 6;

type Dist = [string, number][];
interface SceneSpec { bands: Dist[]; objects: Dist; objectCount: [number, number] }

const SCENES: Record<string, SceneSpec> = {
  countryside: {
    bands: [[['sky', 1]], [['sky', 0.6], ['tree', 0.3], ['mountain', 0.1]], [['tree', 0.4], ['grass', 0.6]], [['grass', 1]], [['grass', 0.9], ['road', 0.1]], [['grass', 1]]],
    objects: [['cow', 3], ['sheep', 3], ['building', 1], ['tree', 1]], objectCount: [1, 3],
  },
  beach: {
    bands: [[['sky', 1]], [['sky', 0.8], ['cloud', 0.2]], [['water', 1]], [['water', 0.7], ['sand', 0.3]], [['sand', 1]], [['sand', 1]]],
    objects: [['person', 3], ['boat', 2], ['umbrella', 1], ['bird', 1]], objectCount: [1, 3],
  },
  city: {
    bands: [[['sky', 0.7], ['building', 0.3]], [['building', 0.8], ['sky', 0.2]], [['building', 0.9], ['tree', 0.1]], [['building', 0.5], ['road', 0.3], ['tree', 0.2]], [['road', 1]], [['road', 0.7], ['sidewalk', 0.3]]],
    objects: [['car', 3], ['person', 2], ['bicycle', 1], ['sign', 1]], objectCount: [1, 4],
  },
  forest: {
    bands: [[['sky', 0.5], ['tree', 0.5]], [['tree', 1]], [['tree', 0.8], ['grass', 0.2]], [['tree', 0.4], ['grass', 0.6]], [['grass', 0.8], ['flower', 0.2]], [['grass', 1]]],
    objects: [['bird', 2], ['flower', 2], ['person', 1], ['dog', 1]], objectCount: [1, 3],
  },
  lake: {
    bands: [[['sky', 1]], [['mountain', 0.7], ['sky', 0.3]], [['tree', 0.5], ['mountain', 0.5]], [['water', 1]], [['water', 1]], [['grass', 0.5], ['water', 0.5]]],
    objects: [['boat', 3], ['bird', 2], ['person', 1]], objectCount: [1, 3],
  },
};

export const SCENE_NAMES = Object.keys(SCENES);

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function sample(d: Dist, r: () => number): string {
  const total = d.reduce((s, [, w]) => s + w, 0);
  let x = r() * total;
  for (const [l, w] of d) if ((x -= w) <= 0) return l;
  return d[d.length - 1][0];
}

function makeGraph(id: string, scene: string, seed: number): Graph {
  const spec = SCENES[scene];
  const r = rng(seed);
  const grid: string[][] = Array.from({ length: GRID }, (_, row) => Array.from({ length: GRID }, () => sample(spec.bands[row], r)));
  // smooth each row a little so regions are contiguous
  for (const row of grid) for (let c = 1; c < GRID; c++) if (r() < 0.5) row[c] = row[c - 1];
  const nObj = spec.objectCount[0] + Math.floor(r() * (spec.objectCount[1] - spec.objectCount[0] + 1));
  for (let k = 0; k < nObj; k++) {
    const label = sample(spec.objects, r);
    const row = 2 + Math.floor(r() * (GRID - 2));
    const col = Math.floor(r() * GRID);
    grid[row][col] = label;
    if (r() < 0.4 && col + 1 < GRID) grid[row][col + 1] = label;
  }
  // connected components -> nodes
  const comp: number[][] = grid.map((row) => row.map(() => -1));
  const nodes: GraphNode[] = [];
  for (let i = 0; i < GRID; i++)
    for (let j = 0; j < GRID; j++) {
      if (comp[i][j] >= 0) continue;
      const nid = nodes.length;
      const stack = [[i, j]];
      comp[i][j] = nid;
      let cells = 0;
      while (stack.length) {
        const [a, b] = stack.pop()!;
        cells++;
        for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = a + da, y = b + db;
          if (x >= 0 && y >= 0 && x < GRID && y < GRID && comp[x][y] < 0 && grid[x][y] === grid[i][j]) {
            comp[x][y] = nid;
            stack.push([x, y]);
          }
        }
      }
      nodes.push({ id: nid, label: grid[i][j], area: +(cells / (GRID * GRID)).toFixed(3) });
    }
  const edgeSet = new Set<string>();
  const edges: Edge[] = [];
  for (let i = 0; i < GRID; i++)
    for (let j = 0; j < GRID; j++)
      for (const [x, y] of [[i + 1, j], [i, j + 1]]) {
        if (x >= GRID || y >= GRID) continue;
        const a = Math.min(comp[i][j], comp[x][y]), b = Math.max(comp[i][j], comp[x][y]);
        if (a !== b && !edgeSet.has(`${a}-${b}`)) { edgeSet.add(`${a}-${b}`); edges.push([a, b]); }
      }
  return { id, scene, nodes, edges };
}

export function buildGraphDatabase(perScene = 8): Graph[] {
  const db: Graph[] = [];
  SCENE_NAMES.forEach((scene, si) => {
    for (let k = 0; k < perScene; k++) db.push(makeGraph(`${scene}-${k + 1}`, scene, 1000 * (si + 1) + k * 17 + 3));
  });
  return db;
}
