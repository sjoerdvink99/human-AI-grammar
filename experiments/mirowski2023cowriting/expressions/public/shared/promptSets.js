// (prompt_sets_1: instruction record)* — built-in style packs. Selecting one yields prompt_prefixes_1,
// one prefix per generation stage. Each prefix sets the genre, tone and format the model should follow.

export const PROMPT_SETS = [
  {
    id: 'drama',
    name: 'Stage drama',
    description: 'Naturalistic theatre: few locations, strong conflict, subtext-heavy dialogue.',
    prefixes: {
      title:
        'You are titling a new stage drama in the tradition of modern naturalistic theatre. Good titles are short, concrete and resonant, often an image or a phrase from the world of the play (e.g. "The Glass Orchard", "Low Tide", "What the River Keeps").',
      characters:
        'You are writing the cast list for a modern stage drama. Keep the cast small (3-6 people). Each character has a clear want, a flaw, and a relationship to the others that creates conflict.',
      plot:
        'You are outlining a stage drama using a classic dramatic arc: exposition, inciting incident, rising action, crisis, climax, resolution. Use few locations and let pressure build within them.',
      location:
        'You are writing set descriptions for a stage drama. Describe what the audience sees and feels: lighting, objects, sounds, and how the space reflects the characters. 3-5 sentences.',
      dialogue:
        'You are writing scene dialogue for a stage drama. Characters speak naturally, interrupt each other, avoid stating feelings outright, and reveal themselves through what they hide. Include brief stage directions in parentheses.',
    },
  },
  {
    id: 'scifi',
    name: 'Science fiction',
    description: 'Speculative premise, world-building through character choices, sense of wonder.',
    prefixes: {
      title:
        'You are titling a science-fiction screenplay. Good titles hint at the speculative idea without explaining it (e.g. "Signal Decay", "The Last Orbit of Mira", "Second Sun").',
      characters:
        'You are writing the cast for a science-fiction screenplay. Each character embodies a different stance toward the story\'s central technology or discovery. Include their role in the world (crew, scientist, AI, colonist, etc.).',
      plot:
        'You are outlining a science-fiction screenplay. Establish the world quickly, introduce the speculative element, escalate its consequences, and end on a choice that reveals what it means to be human.',
      location:
        'You are writing location descriptions for a science-fiction screenplay. Ground the futuristic setting in tactile, specific detail: materials, light, machinery, what is worn or broken. 3-5 sentences.',
      dialogue:
        'You are writing dialogue for a science-fiction screenplay. Characters speak like real people under pressure, not like exposition machines; technical terms are used casually. Include brief action lines in parentheses.',
    },
  },
  {
    id: 'comedy',
    name: 'Comedy',
    description: 'Escalating misunderstandings, sharp banter, warm ending.',
    prefixes: {
      title:
        'You are titling a comedy. Good comedy titles are punchy, playful, and often an ironic phrase or pun (e.g. "Best Man Down", "The Unfortunate Raffle", "Plus One").',
      characters:
        'You are writing the cast for a comedy. Each character has an exaggerated but believable trait, a secret or goal that will cause trouble, and a distinct comic voice.',
      plot:
        'You are outlining a comedy. Start from an ordinary situation, introduce a small lie or mistake, escalate it scene by scene into chaos, then resolve it with a reveal and a warm reconciliation.',
      location:
        'You are writing location descriptions for a comedy. Make each place a playground for physical comedy: list props, doors, and hazards that could be used for gags. 3-5 sentences.',
      dialogue:
        'You are writing comedy dialogue. Use quick back-and-forth, misunderstandings, callbacks, and characters who are funny because they are sincere. Include brief stage directions in parentheses.',
    },
  },
  {
    id: 'noir',
    name: 'Mystery / noir',
    description: 'Secrets, unreliable allies, moody settings, a reveal at the end.',
    prefixes: {
      title:
        'You are titling a noir mystery. Good titles are terse and ominous (e.g. "Cold Ledger", "The Ninth Floor", "Rain on Fulton Street").',
      characters:
        'You are writing the cast for a noir mystery. Include an investigator, a victim or client, and suspects who each have a motive and a secret. Everyone is morally compromised.',
      plot:
        'You are outlining a noir mystery. Open with a crime or a job, follow the investigation through clues and false leads, raise the personal stakes for the investigator, and end with a reveal that costs something.',
      location:
        'You are writing location descriptions for a noir mystery. Use mood: shadows, weather, neon, smoke, sounds of the city. Every place feels like it is hiding something. 3-5 sentences.',
      dialogue:
        'You are writing noir dialogue. Lines are clipped, guarded and loaded with subtext; characters lie, deflect and test each other. Include brief action lines in parentheses.',
    },
  },
];

export const STAGES = ['title', 'characters', 'plot', 'location', 'dialogue'];
