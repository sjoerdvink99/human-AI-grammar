// Built-in original example scripts in the text script format ("time | location | names").
export const SAMPLES: { name: string; source: string }[] = [
  {
    name: 'The Lighthouse Keepers',
    source: `title: The Lighthouse Keepers
# time | location | characters
0 | Harbor | Mara, Tobin, Elsie
0 | Lighthouse | Old Wick
1 | Harbor | Mara, Tobin
1 | Lighthouse | Old Wick, Elsie
2 | Tavern | Tobin, Rook
2 | Lighthouse | Mara, Old Wick, Elsie
3 | Tavern | Tobin, Rook, Mara
3 | Cliffs | Elsie
4 | Cliffs | Elsie, Old Wick
4 | Boat | Tobin, Rook
5 | Boat | Tobin, Rook, Mara
5 | Lighthouse | Old Wick
6 | Storm | Tobin, Rook, Mara, Elsie
6 | Lighthouse | Old Wick
7 | Lighthouse | Mara, Elsie, Old Wick
7 | Harbor | Tobin
8 | Harbor | Mara, Tobin, Elsie, Old Wick
`,
  },
  {
    name: 'Garden Robots',
    source: `{
  "title": "Garden Robots",
  "characters": [
    {"id": "pip", "name": "Pip"}, {"id": "bolt", "name": "Bolt"}, {"id": "fern", "name": "Fern"},
    {"id": "moss", "name": "Moss"}, {"id": "dr_lin", "name": "Dr. Lin"}, {"id": "crow", "name": "Crow"}
  ],
  "scenes": [
    {"time": 0, "location": "Workshop", "characters": ["dr_lin", "pip", "bolt"]},
    {"time": 0, "location": "Greenhouse", "characters": ["fern", "moss"]},
    {"time": 1, "location": "Greenhouse", "characters": ["pip", "fern"]},
    {"time": 1, "location": "Workshop", "characters": ["dr_lin", "bolt"]},
    {"time": 1, "location": "Orchard", "characters": ["moss", "crow"]},
    {"time": 2, "location": "Orchard", "characters": ["pip", "fern", "moss", "crow"]},
    {"time": 2, "location": "Workshop", "characters": ["bolt"]},
    {"time": 3, "location": "Pond", "characters": ["crow", "bolt"]},
    {"time": 3, "location": "Orchard", "characters": ["pip", "fern", "moss"]},
    {"time": 4, "location": "Workshop", "characters": ["dr_lin", "pip", "bolt", "crow"]},
    {"time": 4, "location": "Greenhouse", "characters": ["fern", "moss"]},
    {"time": 5, "location": "Greenhouse", "characters": ["dr_lin", "pip", "bolt", "fern", "moss", "crow"]}
  ]
}`,
  },
];
