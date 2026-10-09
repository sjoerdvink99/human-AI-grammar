// furniture_catalog: artifact visual* — a fixed catalog of furniture, rendered as thumbnails (P2).
import type { FurnitureSpec } from '../shared/schemas';

export const CATALOG: FurnitureSpec[] = [
  { name: 'Double bed', category: 'bed', width: 160, depth: 205, color: '#c9b79c', style: 'scandinavian', shape: 'rect' },
  { name: 'Single bed', category: 'bed', width: 90, depth: 200, color: '#8fa9c4', style: 'modern', shape: 'rect' },
  { name: 'Three-seat sofa', category: 'sofa', width: 220, depth: 90, color: '#6d7f8c', style: 'modern', shape: 'rect' },
  { name: 'Armchair', category: 'armchair', width: 80, depth: 80, color: '#b5584a', style: 'mid-century', shape: 'rect' },
  { name: 'Dining chair', category: 'chair', width: 45, depth: 50, color: '#8a6a4a', style: 'scandinavian', shape: 'rect' },
  { name: 'Office chair', category: 'office_chair', width: 60, depth: 60, color: '#333a40', style: 'ergonomic', shape: 'round' },
  { name: 'Dining table', category: 'dining_table', width: 180, depth: 90, color: '#a07850', style: 'rustic', shape: 'rect' },
  { name: 'Round dining table', category: 'dining_table', width: 110, depth: 110, color: '#d8c3a5', style: 'scandinavian', shape: 'round' },
  { name: 'Coffee table', category: 'coffee_table', width: 110, depth: 60, color: '#5b4636', style: 'modern', shape: 'rect' },
  { name: 'Side table', category: 'side_table', width: 45, depth: 45, color: '#c4a77d', style: 'modern', shape: 'round' },
  { name: 'Desk', category: 'desk', width: 140, depth: 70, color: '#e8e1d5', style: 'minimal', shape: 'rect' },
  { name: 'Wardrobe', category: 'wardrobe', width: 200, depth: 60, color: '#f0ece4', style: 'minimal', shape: 'rect' },
  { name: 'Dresser', category: 'dresser', width: 120, depth: 50, color: '#9c7b5b', style: 'classic', shape: 'rect' },
  { name: 'Bookshelf', category: 'bookshelf', width: 100, depth: 35, color: '#7a5c42', style: 'industrial', shape: 'rect' },
  { name: 'Cabinet', category: 'cabinet', width: 80, depth: 45, color: '#a3b18a', style: 'modern', shape: 'rect' },
  { name: 'TV stand', category: 'tv_stand', width: 160, depth: 40, color: '#2f2f2f', style: 'modern', shape: 'rect' },
  { name: 'Nightstand', category: 'nightstand', width: 45, depth: 40, color: '#c9b79c', style: 'scandinavian', shape: 'rect' },
  { name: 'Bench', category: 'bench', width: 120, depth: 40, color: '#8a6a4a', style: 'rustic', shape: 'rect' },
  { name: 'Rug', category: 'rug', width: 200, depth: 140, color: '#d9a86c', style: 'boho', shape: 'rect' },
  { name: 'Round rug', category: 'rug', width: 150, depth: 150, color: '#9fb8ad', style: 'modern', shape: 'round' },
  { name: 'Floor plant', category: 'plant', width: 50, depth: 50, color: '#4f8a4b', style: 'natural', shape: 'round' },
  { name: 'Floor lamp', category: 'lamp', width: 40, depth: 40, color: '#e9c46a', style: 'modern', shape: 'round' },
];
