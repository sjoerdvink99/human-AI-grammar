import type { Book } from '../../src/types.js';

/** r1_1: the storybook library (original short stories). */
export const BOOKS: Book[] = [
  {
    id: 'pip-moon',
    title: 'Pip and the Paper Moon',
    ageRange: '3–6',
    pages: [
      { text: 'Pip the mouse lived under the old oak tree. Every night she looked up at the moon.', scene: { sky: '#1d2a4d', ground: '#3b5d3a', actors: ['🐭', '🌳', '🌕'] } },
      { text: 'One night, the moon was gone! Clouds had covered the whole sky. Pip felt lonely.', scene: { sky: '#3a3f4f', ground: '#3b5d3a', actors: ['🐭', '☁️', '☁️'] } },
      { text: 'Pip had an idea. She found a piece of yellow paper and cut out a round shape.', scene: { sky: '#3a3f4f', ground: '#6b4f3a', actors: ['🐭', '✂️', '📄'] } },
      { text: 'She climbed to the top of the tree and hung her paper moon on a branch.', scene: { sky: '#3a3f4f', ground: '#3b5d3a', actors: ['🌳', '🐭', '🟡'] } },
      { text: 'An owl flew by and hooted. "What a bright moon!" The owl and Pip laughed together.', scene: { sky: '#1d2a4d', ground: '#3b5d3a', actors: ['🦉', '🐭', '🟡'] } },
      { text: 'When the clouds moved away, the real moon came back. Now Pip had two moons, and a new friend.', scene: { sky: '#1d2a4d', ground: '#3b5d3a', actors: ['🌕', '🦉', '🐭', '🟡'] } },
    ],
  },
  {
    id: 'rosa-garden',
    title: 'Rosa Grows a Garden',
    ageRange: '4–7',
    pages: [
      { text: 'Rosa got a tiny packet of seeds for her birthday. "What will they become?" she wondered.', scene: { sky: '#bfe3ff', ground: '#8a6a45', actors: ['👧', '🎁'] } },
      { text: 'She dug small holes in the soil and dropped one seed in each hole.', scene: { sky: '#bfe3ff', ground: '#8a6a45', actors: ['👧', '🕳️', '🌰'] } },
      { text: 'Every morning Rosa watered the soil. But nothing happened. She was very impatient.', scene: { sky: '#d7ecff', ground: '#8a6a45', actors: ['👧', '🚿'] } },
      { text: 'After many days, tiny green sprouts poked out of the ground. Rosa jumped for joy.', scene: { sky: '#bfe3ff', ground: '#7c9a4a', actors: ['👧', '🌱', '🌱'] } },
      { text: 'A hungry snail started nibbling the leaves. Rosa gently carried it to the grass by the fence.', scene: { sky: '#bfe3ff', ground: '#7c9a4a', actors: ['🐌', '👧', '🌿'] } },
      { text: 'By summer, the garden was full of sunflowers taller than Rosa. She shared the seeds with her neighbours.', scene: { sky: '#ffe9a8', ground: '#7c9a4a', actors: ['🌻', '👧', '🌻', '🌻'] } },
    ],
  },
  {
    id: 'bo-boat',
    title: 'Bo Builds a Boat',
    ageRange: '4–7',
    pages: [
      { text: 'Bo the bear wanted to visit his cousin on the other side of the lake.', scene: { sky: '#a8d8ff', ground: '#4a90c2', actors: ['🐻', '🏝️'] } },
      { text: 'He tied some logs together with strong vines to make a raft.', scene: { sky: '#a8d8ff', ground: '#6b8e4e', actors: ['🐻', '🪵', '🪵'] } },
      { text: 'Halfway across, the vines came loose and the logs began to drift apart. "Oh no!" said Bo.', scene: { sky: '#8fb4d6', ground: '#4a90c2', actors: ['🐻', '🪵', '💦'] } },
      { text: 'A family of beavers swam over. They pushed the logs back together and chewed new pegs to hold them.', scene: { sky: '#a8d8ff', ground: '#4a90c2', actors: ['🦫', '🐻', '🦫'] } },
      { text: 'Bo reached the other side safely. His cousin gave him a big, warm hug.', scene: { sky: '#ffd9a8', ground: '#6b8e4e', actors: ['🐻', '❤️', '🐻'] } },
      { text: 'The next week, Bo invited the beavers to a picnic with honey cakes to say thank you.', scene: { sky: '#ffd9a8', ground: '#6b8e4e', actors: ['🦫', '🍯', '🐻', '🦫'] } },
    ],
  },
];
