// `assets`: the library of 3D object models.
// Models are procedural: each is a list of primitive parts. Asset ids are deliberately opaque —
// names, categories and labels come only from process 1 (model_1 annotating thumbnails).

export type Shape = 'box' | 'cylinder' | 'sphere' | 'cone' | 'torus';

export interface Part {
  shape: Shape;
  /** box: [w,h,d]; cylinder: [rTop,rBottom,h]; sphere: [r]; cone: [r,h]; torus: [r,tube] */
  size: number[];
  pos: [number, number, number];
  rot?: [number, number, number]; // degrees
  /** fixed colour; if omitted the part takes the object's colour and material */
  color?: string;
  emissive?: boolean;
  opacity?: number;
}

export interface AssetDef {
  id: string;
  defaultColor: string;
  parts: Part[];
}

const WOOD = '#8a5a35';
const DARK = '#2b2b2b';
const METAL = '#9aa0a6';
const WHITE = '#f2f2f2';
const LEAF = '#3f8f3a';
const POT = '#b5653d';

const legs4 = (w: number, d: number, h: number, r = 0.025, color = WOOD): Part[] =>
  [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].map(([sx, sz]) => ({ shape: 'cylinder', size: [r, r, h], pos: [(sx * w) / 2, h / 2, (sz * d) / 2], color }));

export const ASSETS: AssetDef[] = [
  // dining chair
  {
    id: 'm01',
    defaultColor: '#a0663c',
    parts: [
      ...legs4(0.38, 0.38, 0.45),
      { shape: 'box', size: [0.45, 0.05, 0.45], pos: [0, 0.47, 0] },
      { shape: 'box', size: [0.45, 0.5, 0.04], pos: [0, 0.74, -0.2] },
    ],
  },
  // armchair
  {
    id: 'm02',
    defaultColor: '#4f6d8f',
    parts: [
      { shape: 'box', size: [0.85, 0.4, 0.8], pos: [0, 0.25, 0] },
      { shape: 'box', size: [0.85, 0.5, 0.18], pos: [0, 0.65, -0.31] },
      { shape: 'box', size: [0.15, 0.25, 0.8], pos: [-0.35, 0.55, 0] },
      { shape: 'box', size: [0.15, 0.25, 0.8], pos: [0.35, 0.55, 0] },
      ...legs4(0.7, 0.65, 0.05, 0.03, DARK),
    ],
  },
  // office chair
  {
    id: 'm03',
    defaultColor: '#222831',
    parts: [
      { shape: 'cylinder', size: [0.3, 0.3, 0.04], pos: [0, 0.04, 0], color: DARK },
      { shape: 'cylinder', size: [0.03, 0.03, 0.4], pos: [0, 0.26, 0], color: METAL },
      { shape: 'box', size: [0.5, 0.08, 0.48], pos: [0, 0.48, 0] },
      { shape: 'box', size: [0.46, 0.55, 0.06], pos: [0, 0.82, -0.23], rot: [-8, 0, 0] },
    ],
  },
  // bar stool
  {
    id: 'm04',
    defaultColor: '#c0392b',
    parts: [
      { shape: 'cylinder', size: [0.2, 0.2, 0.03], pos: [0, 0.015, 0], color: METAL },
      { shape: 'cylinder', size: [0.025, 0.025, 0.7], pos: [0, 0.37, 0], color: METAL },
      { shape: 'torus', size: [0.15, 0.012], pos: [0, 0.3, 0], rot: [90, 0, 0], color: METAL },
      { shape: 'cylinder', size: [0.19, 0.17, 0.07], pos: [0, 0.75, 0] },
    ],
  },
  // two-seat sofa
  {
    id: 'm05',
    defaultColor: '#7a8b6f',
    parts: [
      { shape: 'box', size: [1.7, 0.4, 0.85], pos: [0, 0.25, 0] },
      { shape: 'box', size: [1.7, 0.45, 0.2], pos: [0, 0.65, -0.33] },
      { shape: 'box', size: [0.18, 0.25, 0.85], pos: [-0.76, 0.55, 0] },
      { shape: 'box', size: [0.18, 0.25, 0.85], pos: [0.76, 0.55, 0] },
      { shape: 'box', size: [0.66, 0.1, 0.6], pos: [-0.34, 0.5, 0.05] },
      { shape: 'box', size: [0.66, 0.1, 0.6], pos: [0.34, 0.5, 0.05] },
      ...legs4(1.55, 0.7, 0.05, 0.03, DARK),
    ],
  },
  // three-seat long sofa
  {
    id: 'm06',
    defaultColor: '#9b7e6b',
    parts: [
      { shape: 'box', size: [2.4, 0.38, 0.95], pos: [0, 0.24, 0] },
      { shape: 'box', size: [2.4, 0.4, 0.22], pos: [0, 0.6, -0.36] },
      { shape: 'box', size: [0.16, 0.18, 0.95], pos: [-1.12, 0.5, 0] },
      { shape: 'box', size: [0.16, 0.18, 0.95], pos: [1.12, 0.5, 0] },
    ],
  },
  // dining table
  {
    id: 'm07',
    defaultColor: '#9c6b43',
    parts: [{ shape: 'box', size: [1.6, 0.05, 0.9], pos: [0, 0.75, 0] }, ...legs4(1.45, 0.75, 0.73, 0.035)],
  },
  // coffee table
  {
    id: 'm08',
    defaultColor: '#5d4037',
    parts: [
      { shape: 'box', size: [1.1, 0.05, 0.6], pos: [0, 0.42, 0] },
      { shape: 'box', size: [1.0, 0.03, 0.5], pos: [0, 0.12, 0] },
      ...legs4(1.0, 0.5, 0.42, 0.025, DARK),
    ],
  },
  // round side table
  {
    id: 'm09',
    defaultColor: '#d7ccc8',
    parts: [
      { shape: 'cylinder', size: [0.25, 0.25, 0.03], pos: [0, 0.55, 0] },
      { shape: 'cylinder', size: [0.03, 0.03, 0.54], pos: [0, 0.27, 0], color: METAL },
      { shape: 'cylinder', size: [0.18, 0.18, 0.02], pos: [0, 0.01, 0], color: METAL },
    ],
  },
  // desk
  {
    id: 'm10',
    defaultColor: '#eeeeee',
    parts: [
      { shape: 'box', size: [1.4, 0.04, 0.7], pos: [0, 0.74, 0] },
      { shape: 'box', size: [0.04, 0.72, 0.65], pos: [-0.66, 0.36, 0], color: DARK },
      { shape: 'box', size: [0.4, 0.55, 0.62], pos: [0.48, 0.44, 0] },
      { shape: 'box', size: [0.04, 0.72, 0.65], pos: [0.66, 0.36, 0], color: DARK },
    ],
  },
  // single bed
  {
    id: 'm11',
    defaultColor: '#90a4ae',
    parts: [
      { shape: 'box', size: [1.0, 0.3, 2.0], pos: [0, 0.2, 0], color: WOOD },
      { shape: 'box', size: [0.95, 0.18, 1.95], pos: [0, 0.44, 0], color: WHITE },
      { shape: 'box', size: [0.97, 0.06, 1.4], pos: [0, 0.55, 0.28] },
      { shape: 'box', size: [0.5, 0.1, 0.3], pos: [0, 0.58, -0.75], color: WHITE },
      { shape: 'box', size: [1.0, 0.8, 0.06], pos: [0, 0.45, -1.0], color: WOOD },
    ],
  },
  // double bed
  {
    id: 'm12',
    defaultColor: '#b39ddb',
    parts: [
      { shape: 'box', size: [1.6, 0.3, 2.1], pos: [0, 0.2, 0], color: DARK },
      { shape: 'box', size: [1.55, 0.2, 2.05], pos: [0, 0.45, 0], color: WHITE },
      { shape: 'box', size: [1.57, 0.06, 1.5], pos: [0, 0.57, 0.28] },
      { shape: 'box', size: [0.6, 0.1, 0.32], pos: [-0.38, 0.6, -0.8], color: WHITE },
      { shape: 'box', size: [0.6, 0.1, 0.32], pos: [0.38, 0.6, -0.8], color: WHITE },
      { shape: 'box', size: [1.7, 1.1, 0.08], pos: [0, 0.6, -1.05], color: DARK },
    ],
  },
  // bookshelf
  {
    id: 'm13',
    defaultColor: '#a1887f',
    parts: [
      { shape: 'box', size: [0.04, 1.8, 0.35], pos: [-0.4, 0.9, 0] },
      { shape: 'box', size: [0.04, 1.8, 0.35], pos: [0.4, 0.9, 0] },
      { shape: 'box', size: [0.84, 1.8, 0.02], pos: [0, 0.9, -0.17] },
      ...[0.02, 0.45, 0.9, 1.35, 1.78].map((y): Part => ({ shape: 'box', size: [0.8, 0.03, 0.35], pos: [0, y, 0] })),
      { shape: 'box', size: [0.05, 0.3, 0.25], pos: [-0.3, 0.62, 0], color: '#c62828' },
      { shape: 'box', size: [0.05, 0.28, 0.25], pos: [-0.24, 0.61, 0], color: '#1565c0' },
      { shape: 'box', size: [0.06, 0.32, 0.25], pos: [-0.17, 0.63, 0], color: '#2e7d32' },
      { shape: 'box', size: [0.05, 0.3, 0.25], pos: [0.1, 1.07, 0], color: '#f9a825' },
      { shape: 'box', size: [0.05, 0.26, 0.25], pos: [0.16, 1.05, 0], color: '#6a1b9a' },
    ],
  },
  // wardrobe
  {
    id: 'm14',
    defaultColor: '#efebe9',
    parts: [
      { shape: 'box', size: [1.2, 2.0, 0.6], pos: [0, 1.0, 0] },
      { shape: 'box', size: [0.01, 1.9, 0.01], pos: [0, 1.0, 0.305], color: DARK },
      { shape: 'cylinder', size: [0.012, 0.012, 0.25], pos: [-0.06, 1.05, 0.32], color: METAL },
      { shape: 'cylinder', size: [0.012, 0.012, 0.25], pos: [0.06, 1.05, 0.32], color: METAL },
    ],
  },
  // chest of drawers
  {
    id: 'm15',
    defaultColor: '#795548',
    parts: [
      { shape: 'box', size: [1.0, 0.85, 0.45], pos: [0, 0.47, 0] },
      ...[0.2, 0.47, 0.74].map((y): Part => ({ shape: 'box', size: [0.9, 0.22, 0.02], pos: [0, y, 0.23], color: '#a1887f' })),
      ...[0.2, 0.47, 0.74].map((y): Part => ({ shape: 'box', size: [0.15, 0.025, 0.03], pos: [0, y, 0.25], color: METAL })),
      ...legs4(0.9, 0.38, 0.05, 0.02, DARK),
    ],
  },
  // nightstand
  {
    id: 'm16',
    defaultColor: '#bcaaa4',
    parts: [
      { shape: 'box', size: [0.45, 0.5, 0.4], pos: [0, 0.3, 0] },
      { shape: 'box', size: [0.4, 0.18, 0.02], pos: [0, 0.4, 0.2], color: '#8d6e63' },
      { shape: 'sphere', size: [0.02], pos: [0, 0.4, 0.22], color: METAL },
      ...legs4(0.38, 0.33, 0.05, 0.015, DARK),
    ],
  },
  // floor lamp
  {
    id: 'm17',
    defaultColor: '#fff3c4',
    parts: [
      { shape: 'cylinder', size: [0.16, 0.16, 0.03], pos: [0, 0.015, 0], color: DARK },
      { shape: 'cylinder', size: [0.015, 0.015, 1.5], pos: [0, 0.77, 0], color: DARK },
      { shape: 'cylinder', size: [0.15, 0.22, 0.3], pos: [0, 1.6, 0], opacity: 0.9 },
      { shape: 'sphere', size: [0.05], pos: [0, 1.55, 0], color: '#fff8e1', emissive: true },
    ],
  },
  // table lamp
  {
    id: 'm18',
    defaultColor: '#ffe0b2',
    parts: [
      { shape: 'sphere', size: [0.09], pos: [0, 0.09, 0], color: '#546e7a' },
      { shape: 'cylinder', size: [0.01, 0.01, 0.2], pos: [0, 0.25, 0], color: METAL },
      { shape: 'cylinder', size: [0.1, 0.16, 0.18], pos: [0, 0.42, 0] },
    ],
  },
  // pendant ceiling light (hangs from ceiling; base at y=0 means place at ceiling height)
  {
    id: 'm19',
    defaultColor: '#263238',
    parts: [
      { shape: 'cylinder', size: [0.005, 0.005, 0.8], pos: [0, 0.6, 0], color: DARK },
      { shape: 'cone', size: [0.22, 0.2], pos: [0, 0.1, 0] },
      { shape: 'sphere', size: [0.05], pos: [0, 0.02, 0], color: '#fff8e1', emissive: true },
    ],
  },
  // potted plant (small)
  {
    id: 'm20',
    defaultColor: POT,
    parts: [
      { shape: 'cylinder', size: [0.14, 0.1, 0.25], pos: [0, 0.125, 0] },
      { shape: 'sphere', size: [0.2], pos: [0, 0.4, 0], color: LEAF },
      { shape: 'sphere', size: [0.14], pos: [0.1, 0.5, 0.05], color: '#4caf50' },
    ],
  },
  // tall plant
  {
    id: 'm21',
    defaultColor: '#eceff1',
    parts: [
      { shape: 'cylinder', size: [0.2, 0.16, 0.4], pos: [0, 0.2, 0] },
      { shape: 'cylinder', size: [0.02, 0.025, 1.0], pos: [0, 0.8, 0], color: '#6d4c41' },
      { shape: 'cone', size: [0.35, 0.6], pos: [0, 1.2, 0], color: LEAF },
      { shape: 'cone', size: [0.28, 0.5], pos: [0, 1.5, 0], color: '#388e3c' },
    ],
  },
  // cactus
  {
    id: 'm22',
    defaultColor: '#e0c097',
    parts: [
      { shape: 'cylinder', size: [0.12, 0.1, 0.18], pos: [0, 0.09, 0] },
      { shape: 'cylinder', size: [0.06, 0.07, 0.4], pos: [0, 0.38, 0], color: '#558b2f' },
      { shape: 'cylinder', size: [0.035, 0.035, 0.15], pos: [0.09, 0.42, 0], rot: [0, 0, -60], color: '#558b2f' },
      { shape: 'cylinder', size: [0.03, 0.03, 0.12], pos: [0.14, 0.5, 0], color: '#558b2f' },
    ],
  },
  // rectangular rug
  {
    id: 'm23',
    defaultColor: '#b71c1c',
    parts: [
      { shape: 'box', size: [2.0, 0.01, 1.4], pos: [0, 0.005, 0] },
      { shape: 'box', size: [1.7, 0.012, 1.1], pos: [0, 0.006, 0], color: '#f5e6c8' },
      { shape: 'box', size: [1.4, 0.014, 0.8], pos: [0, 0.007, 0] },
    ],
  },
  // round rug
  {
    id: 'm24',
    defaultColor: '#607d8b',
    parts: [
      { shape: 'cylinder', size: [0.9, 0.9, 0.01], pos: [0, 0.005, 0] },
      { shape: 'cylinder', size: [0.6, 0.6, 0.012], pos: [0, 0.006, 0], color: '#cfd8dc' },
    ],
  },
  // vase
  {
    id: 'm25',
    defaultColor: '#1e88e5',
    parts: [
      { shape: 'sphere', size: [0.1], pos: [0, 0.1, 0] },
      { shape: 'cylinder', size: [0.04, 0.06, 0.15], pos: [0, 0.25, 0] },
      { shape: 'sphere', size: [0.03], pos: [0, 0.38, 0], color: '#e91e63' },
      { shape: 'sphere', size: [0.03], pos: [0.04, 0.36, 0.02], color: '#ffeb3b' },
    ],
  },
  // television on stand
  {
    id: 'm26',
    defaultColor: '#111111',
    parts: [
      { shape: 'box', size: [1.5, 0.45, 0.4], pos: [0, 0.225, 0], color: '#6d4c41' },
      { shape: 'box', size: [0.3, 0.04, 0.2], pos: [0, 0.47, 0], color: DARK },
      { shape: 'box', size: [0.04, 0.12, 0.04], pos: [0, 0.53, 0], color: DARK },
      { shape: 'box', size: [1.25, 0.72, 0.05], pos: [0, 0.95, 0] },
      { shape: 'box', size: [1.2, 0.67, 0.01], pos: [0, 0.95, 0.026], color: '#1a237e', emissive: true },
    ],
  },
  // computer monitor (desktop)
  {
    id: 'm27',
    defaultColor: '#212121',
    parts: [
      { shape: 'box', size: [0.25, 0.015, 0.18], pos: [0, 0.008, 0], color: METAL },
      { shape: 'box', size: [0.04, 0.25, 0.03], pos: [0, 0.13, -0.03], color: METAL },
      { shape: 'box', size: [0.6, 0.36, 0.03], pos: [0, 0.38, 0] },
      { shape: 'box', size: [0.57, 0.33, 0.005], pos: [0, 0.38, 0.016], color: '#0d47a1', emissive: true },
    ],
  },
  // refrigerator
  {
    id: 'm28',
    defaultColor: '#cfd8dc',
    parts: [
      { shape: 'box', size: [0.7, 1.8, 0.7], pos: [0, 0.9, 0] },
      { shape: 'box', size: [0.7, 0.01, 0.01], pos: [0, 1.2, 0.355], color: DARK },
      { shape: 'box', size: [0.03, 0.4, 0.04], pos: [0.28, 1.45, 0.37], color: METAL },
      { shape: 'box', size: [0.03, 0.5, 0.04], pos: [0.28, 0.85, 0.37], color: METAL },
    ],
  },
  // kitchen counter with sink
  {
    id: 'm29',
    defaultColor: '#fafafa',
    parts: [
      { shape: 'box', size: [1.8, 0.86, 0.6], pos: [0, 0.43, 0] },
      { shape: 'box', size: [1.84, 0.04, 0.64], pos: [0, 0.88, 0], color: '#424242' },
      { shape: 'box', size: [0.5, 0.02, 0.38], pos: [0.4, 0.9, 0], color: METAL },
      { shape: 'cylinder', size: [0.015, 0.015, 0.25], pos: [0.4, 1.02, -0.22], color: METAL },
    ],
  },
  // bench
  {
    id: 'm30',
    defaultColor: '#8d6e63',
    parts: [
      { shape: 'box', size: [1.4, 0.05, 0.38], pos: [0, 0.45, 0] },
      { shape: 'box', size: [0.06, 0.43, 0.34], pos: [-0.6, 0.215, 0], color: DARK },
      { shape: 'box', size: [0.06, 0.43, 0.34], pos: [0.6, 0.215, 0], color: DARK },
    ],
  },
  // wall mirror (stands on floor, leaning)
  {
    id: 'm31',
    defaultColor: '#c9a227',
    parts: [
      { shape: 'box', size: [0.7, 1.7, 0.05], pos: [0, 0.85, 0], rot: [-6, 0, 0] },
      { shape: 'box', size: [0.6, 1.6, 0.01], pos: [0, 0.85, 0.03], rot: [-6, 0, 0], color: '#b3e5fc' },
    ],
  },
  // framed picture on easel
  {
    id: 'm32',
    defaultColor: '#3e2723',
    parts: [
      { shape: 'box', size: [0.03, 1.4, 0.03], pos: [-0.25, 0.7, 0], rot: [-10, 0, 8], color: WOOD },
      { shape: 'box', size: [0.03, 1.4, 0.03], pos: [0.25, 0.7, 0], rot: [-10, 0, -8], color: WOOD },
      { shape: 'box', size: [0.7, 0.55, 0.04], pos: [0, 1.0, 0.1], rot: [-10, 0, 0] },
      { shape: 'box', size: [0.6, 0.45, 0.01], pos: [0, 1.0, 0.125], rot: [-10, 0, 0], color: '#ff8a65' },
    ],
  },
];

export const ASSET_BY_ID = new Map(ASSETS.map((a) => [a.id, a]));
