// r2: style presets (instruction record)*. Selecting one yields r3: its per-stage guidance texts.
export const PRESETS = [
  {
    id: 'drama',
    name: 'Contemporary drama',
    description: 'Grounded, character-driven, naturalistic dialogue.',
    guidance: {
      title: 'Titles are short (1-4 words), concrete, and quietly evocative, e.g. "Night Ferry", "The Long Thaw".',
      characters: 'Characters are ordinary people with a private want and a flaw. Describe each in 1-2 sentences covering role, want, and contradiction.',
      plot: 'Use a classic dramatic arc (exposition, inciting incident, rising action, climax, falling action, resolution). Beats are concrete actions, not themes.',
      location: 'Locations are real-world places described through specific sensory detail in 2-4 sentences.',
      dialogue: 'Dialogue is naturalistic and subtextual: people avoid saying what they mean. Short lines, interruptions allowed. Minimal stage directions in parentheses.',
    },
  },
  {
    id: 'scifi',
    name: 'Science fiction',
    description: 'Speculative worlds, ideas pushed to their consequences.',
    guidance: {
      title: 'Titles hint at the speculative idea, e.g. "Orbital Decay", "The Memory Tax".',
      characters: 'Characters are shaped by the world\'s central technology or idea. Give each a role in that world and a personal stake, in 1-2 sentences.',
      plot: 'The plot explores the consequences of one speculative premise. Follow a dramatic arc; each beat should reveal more of the world.',
      location: 'Locations are imagined but internally consistent; describe architecture, light, sound, and what the technology looks like in 2-4 sentences.',
      dialogue: 'Dialogue avoids exposition dumps; the world is revealed through what characters take for granted. Stage directions in parentheses.',
    },
  },
  {
    id: 'comedy',
    name: 'Comedy',
    description: 'Escalating situations, sharp exchanges, warmth.',
    guidance: {
      title: 'Titles are playful, punny or ironic, e.g. "Best Man Down", "Ten Percent Haunted".',
      characters: 'Characters have one exaggerated trait that clashes with the others. Describe each in 1-2 sentences.',
      plot: 'Situations escalate scene by scene: each beat makes the problem worse before a warm resolution.',
      location: 'Locations are recognisable and slightly absurd; 2-3 sentences, include one comic detail.',
      dialogue: 'Dialogue is quick, with misunderstandings, call-backs and rule-of-three jokes. Stage directions in parentheses.',
    },
  },
  {
    id: 'fable',
    name: 'Myth & fable',
    description: 'Archetypal figures, heightened language, a moral turn.',
    guidance: {
      title: 'Titles sound like old tales, e.g. "The Weaver and the Wolf", "Salt for the King".',
      characters: 'Characters are archetypes (the trickster, the elder, the fool) with one memorable attribute each. 1-2 sentences.',
      plot: 'Follow a folktale structure: a lack, a journey, trials in threes, a reversal, a moral ending.',
      location: 'Locations are timeless and symbolic; describe them in 2-3 sentences of heightened, rhythmic prose.',
      dialogue: 'Dialogue is heightened and rhythmic, with formal address and occasional verse. Stage directions in parentheses.',
    },
  },
];

export const STAGES = ['title', 'characters', 'plot', 'location', 'dialogue'];
