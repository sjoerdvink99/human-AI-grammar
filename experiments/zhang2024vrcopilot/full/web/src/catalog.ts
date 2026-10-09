// furniture_catalog: the (wrist-mounted) catalog of 3D furniture models.
import { DEFAULT_SIZE, type Category, type FurnitureSpec, type Style } from '../../shared/types.ts';

const item = (name: string, category: Category, style: Style, color: string, scale: [number, number, number] = [1, 1, 1]): FurnitureSpec => {
  const [w, d, h] = DEFAULT_SIZE[category];
  return { name, category, style, color, size: { w: +(w * scale[0]).toFixed(2), d: +(d * scale[1]).toFixed(2), h: +(h * scale[2]).toFixed(2) } };
};

export const CATALOG: FurnitureSpec[] = [
  item('Oslo double bed', 'bed', 'scandinavian', '#c9c3b8'),
  item('Chesterfield king bed', 'bed', 'classic', '#6b2e2e', [1.15, 1, 1.2]),
  item('Birch nightstand', 'nightstand', 'scandinavian', '#e2d3b9'),
  item('Black nightstand', 'nightstand', 'modern', '#2e2e2e'),
  item('Oak wardrobe', 'wardrobe', 'rustic', '#8a6038', [1.4, 1, 1]),
  item('White wardrobe', 'wardrobe', 'minimal', '#f0eee9'),
  item('Walnut dresser', 'dresser', 'classic', '#5c3b23'),
  item('Steel-frame desk', 'desk', 'industrial', '#6d5440'),
  item('White writing desk', 'desk', 'minimal', '#f2f2f2', [0.9, 1, 1]),
  item('Ash dining chair', 'chair', 'scandinavian', '#d8c2a0'),
  item('Black side chair', 'chair', 'modern', '#262626'),
  item('Velvet armchair', 'armchair', 'classic', '#2f5d50'),
  item('Mustard lounge chair', 'armchair', 'modern', '#c9962b'),
  item('Grey three-seat sofa', 'sofa', 'scandinavian', '#8d9095'),
  item('Leather sofa', 'sofa', 'industrial', '#7a4a2a', [1.1, 1, 1]),
  item('Blue two-seat sofa', 'sofa', 'modern', '#2f4f7f', [0.75, 1, 1]),
  item('Oak coffee table', 'coffee_table', 'scandinavian', '#c8a77a'),
  item('Marble coffee table', 'coffee_table', 'modern', '#e8e6e1', [0.8, 1, 1]),
  item('Farmhouse dining table', 'dining_table', 'rustic', '#8a6038', [1.2, 1, 1]),
  item('Round-edge dining table', 'dining_table', 'minimal', '#efece6'),
  item('Low TV stand', 'tv_stand', 'modern', '#3a3a3a'),
  item('Tall bookshelf', 'bookshelf', 'industrial', '#4a4a4a'),
  item('Pine bookshelf', 'bookshelf', 'rustic', '#b48a5a', [1.2, 1, 1]),
  item('Storage cabinet', 'cabinet', 'scandinavian', '#a7b5a0'),
  item('Floor lamp', 'lamp', 'modern', '#f5e6c8'),
  item('Arc lamp', 'lamp', 'industrial', '#d9d9d9', [1, 1, 1.2]),
  item('Fiddle-leaf fig', 'plant', 'minimal', '#d9d3c7'),
  item('Snake plant', 'plant', 'rustic', '#9a5b3b', [0.8, 0.8, 0.8]),
  item('Beige rug', 'rug', 'minimal', '#d9ccb4'),
  item('Persian rug', 'rug', 'classic', '#8c2f39', [1.2, 1.3, 1]),
];
