// style_catalog_1*: 125 curated artistic styles (process 8 input).
export const STYLE_CATALOG: string[] = [
  // Art movements (40)
  "Impressionism", "Post-Impressionism", "Pointillism", "Expressionism", "Fauvism",
  "Cubism", "Futurism", "Dadaism", "Surrealism", "Art Nouveau",
  "Art Deco", "Bauhaus", "De Stijl", "Constructivism", "Suprematism",
  "Abstract Expressionism", "Color Field painting", "Pop Art", "Op Art", "Minimalism",
  "Baroque", "Renaissance", "Rococo", "Romanticism", "Realism",
  "Neoclassicism", "Pre-Raphaelite", "Symbolism", "Vorticism", "Precisionism",
  "Social Realism", "Magic Realism", "Hudson River School", "Tonalism", "Neo-Expressionism",
  "Lowbrow art", "Street art", "Graffiti", "Psychedelic art", "Vaporwave",
  // Painting & drawing media (25)
  "oil painting", "watercolor", "gouache", "acrylic painting", "fresco",
  "ink wash painting", "charcoal drawing", "pencil sketch", "pastel drawing", "colored pencil drawing",
  "pen and ink illustration", "encaustic painting", "tempera painting", "airbrush art", "finger painting",
  "impasto painting", "chalk drawing", "crayon drawing", "marker rendering", "spray paint mural",
  "Chinese brush painting", "Persian miniature", "Byzantine icon", "illuminated manuscript", "cave painting",
  // Printmaking & graphic (20)
  "woodcut print", "linocut print", "etching", "lithograph", "screen print",
  "risograph print", "ukiyo-e", "propaganda poster", "Swiss International Style poster", "halftone comic",
  "manga", "Franco-Belgian comic (ligne claire)", "American superhero comic", "children's book illustration", "editorial cartoon",
  "infographic", "technical blueprint", "botanical illustration", "scientific illustration", "vintage travel poster",
  // Photography (20)
  "editorial photograph", "photojournalism", "documentary photography", "black-and-white photography", "street photography",
  "portrait photography", "fashion photography", "macro photography", "aerial photography", "long exposure photography",
  "film noir still", "cinematic still", "polaroid photo", "tilt-shift photography", "infrared photography",
  "daguerreotype", "cyanotype", "double exposure", "product photography", "night photography",
  // Digital, 3D & craft (20)
  "mixed-media collage", "paper cut-out", "origami", "papercraft diorama", "claymation",
  "low-poly 3D", "isometric illustration", "pixel art", "voxel art", "flat vector illustration",
  "3D render", "glitch art", "synthwave", "cyberpunk", "steampunk",
  "stained glass", "mosaic", "embroidery", "tapestry", "graphic novel",
];

/** default_generation_styles_1*: photo, painting, collage (processes 4–7, 14). */
export const DEFAULT_GENERATION_STYLES: string[] = ["editorial photograph", "oil painting", "mixed-media collage"];

/** default_explorer_styles_1*: the style browser's predefined options (process 13). */
export const DEFAULT_EXPLORER_STYLES: string[] = [
  "watercolor", "pencil sketch", "linocut print", "ukiyo-e", "Art Deco", "Pop Art",
  "Surrealism", "flat vector illustration", "isometric illustration", "paper cut-out", "black-and-white photography", "3D render",
];
