// r2 (artifact record)* — library of zone-type records used by tool_2 match.

/** Canonical object kinds a layout may contain. */
export const OBJECT_KINDS = [
  'sofa', 'armchair', 'tv', 'coffee_table', 'rug',
  'dining_table', 'chair',
  'stove', 'fridge', 'sink', 'counter',
  'bed', 'nightstand', 'wardrobe', 'dresser',
  'desk', 'office_chair', 'bookshelf',
  'toilet', 'shower', 'bathtub', 'washbasin',
  'cabinet', 'shoe_rack', 'coat_rack', 'plant', 'lamp',
];

/** Synonyms mapped to canonical kinds by tool_1 normalisation. */
export const KIND_SYNONYMS = {
  couch: 'sofa', settee: 'sofa', television: 'tv', 'coffee table': 'coffee_table',
  'dining table': 'dining_table', table: 'dining_table', seat: 'chair', stool: 'chair',
  oven: 'stove', cooker: 'stove', range: 'stove', refrigerator: 'fridge',
  'kitchen sink': 'sink', worktop: 'counter', countertop: 'counter',
  'night stand': 'nightstand', 'bedside table': 'nightstand', closet: 'wardrobe',
  'chest of drawers': 'dresser', 'office chair': 'office_chair', shelf: 'bookshelf',
  bookcase: 'bookshelf', wc: 'toilet', bath: 'bathtub', basin: 'washbasin',
  'shoe rack': 'shoe_rack', 'coat rack': 'coat_rack', 'floor lamp': 'lamp',
};

export const UNASSIGNED = 'unassigned';

/** @type {Array<{id:string,name:string,kinds:string[],area:[number,number],color:string}>} */
export const ZONE_TYPES = [
  { id: 'living', name: 'Living', kinds: ['sofa', 'armchair', 'tv', 'coffee_table', 'rug', 'lamp', 'plant'], area: [6, 40], color: '#e8a33d' },
  { id: 'dining', name: 'Dining', kinds: ['dining_table', 'chair'], area: [3, 20], color: '#c8553d' },
  { id: 'kitchen', name: 'Kitchen', kinds: ['stove', 'fridge', 'sink', 'counter'], area: [3, 20], color: '#4f9d69' },
  { id: 'sleeping', name: 'Sleeping', kinds: ['bed', 'nightstand', 'wardrobe', 'dresser', 'lamp'], area: [5, 30], color: '#5b7fc7' },
  { id: 'work', name: 'Work', kinds: ['desk', 'office_chair', 'bookshelf', 'lamp'], area: [2, 15], color: '#8a62b8' },
  { id: 'bath', name: 'Bath', kinds: ['toilet', 'shower', 'bathtub', 'washbasin', 'cabinet'], area: [2, 12], color: '#3aa6b9' },
  { id: 'entry', name: 'Entry / Storage', kinds: ['shoe_rack', 'coat_rack', 'cabinet'], area: [0.5, 8], color: '#8c8c8c' },
];

export const LABEL_SET = [...ZONE_TYPES.map((t) => t.id), UNASSIGNED];
