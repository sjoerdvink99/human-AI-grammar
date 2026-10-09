/**
 * modifier_corpus: artifact language*
 * Curated style-modifier vocabulary (mediums, movements, artists, lighting, colour, camera, quality),
 * used by model_4 keyword matching (CLIP-Interrogator style) and by the synthetic DiffusionDB builder.
 */
export const MODIFIER_CATEGORIES: Record<string, string[]> = {
  medium: [
    'oil painting', 'watercolor', 'acrylic painting', 'gouache', 'ink drawing', 'pencil sketch', 'charcoal drawing',
    'pastel drawing', 'digital painting', 'concept art', 'matte painting', '3d render', 'octane render',
    'unreal engine', 'low poly', 'pixel art', 'vector art', 'flat illustration', 'paper cutout', 'collage',
    'woodblock print', 'linocut', 'screen print', 'stained glass', 'mosaic', 'claymation', 'origami',
    'photograph', 'polaroid photo', 'film photography', 'cyanotype', 'isometric illustration', 'line art',
    "children's book illustration", 'comic book art', 'manga', 'anime', 'storybook illustration', 'tapestry',
    'embroidery', 'fresco', 'ukiyo-e', 'sumi-e', 'blueprint', 'technical drawing', 'chalk art', 'graffiti',
  ],
  movement: [
    'impressionism', 'post-impressionism', 'expressionism', 'surrealism', 'cubism', 'art nouveau', 'art deco',
    'bauhaus', 'pop art', 'minimalism', 'baroque', 'renaissance', 'romanticism', 'pointillism', 'fauvism',
    'futurism', 'constructivism', 'de stijl', 'abstract expressionism', 'photorealism', 'hyperrealism',
    'synthwave', 'vaporwave', 'cyberpunk', 'steampunk', 'solarpunk', 'dieselpunk', 'gothic', 'rococo',
    'brutalism', 'memphis design', 'psychedelic art', 'folk art', 'naive art', 'tonalism', 'luminism',
  ],
  artist: [
    'by Claude Monet', 'by Vincent van Gogh', 'by Katsushika Hokusai', 'by Gustav Klimt', 'by Alphonse Mucha',
    'by Rembrandt', 'by Johannes Vermeer', 'by J. M. W. Turner', 'by Caspar David Friedrich', 'by Hieronymus Bosch',
    'by Pieter Bruegel', 'by Henri Matisse', 'by Paul Cézanne', 'by Georges Seurat', 'by Edvard Munch',
    'by Wassily Kandinsky', 'by Piet Mondrian', 'by Albrecht Dürer', 'by John William Waterhouse',
    'by Ivan Aivazovsky', 'by Hiroshige', 'by William Morris', 'by Odilon Redon', 'by Egon Schiele',
    'by Paul Klee', 'by Arthur Rackham', 'by Edward Hopper', 'by Winslow Homer', 'by Albert Bierstadt',
    'by Thomas Cole', 'by Mary Cassatt', 'by Berthe Morisot', 'by Kay Nielsen', 'by Gustave Doré',
  ],
  lighting: [
    'golden hour', 'blue hour', 'volumetric lighting', 'god rays', 'rim lighting', 'backlit', 'soft lighting',
    'dramatic lighting', 'cinematic lighting', 'studio lighting', 'neon lighting', 'candlelight', 'moonlight',
    'bioluminescent', 'chiaroscuro', 'high key', 'low key', 'overcast light', 'sunset glow', 'harsh shadows',
    'diffuse light', 'glowing', 'lens flare', 'ambient occlusion',
  ],
  color: [
    'pastel colors', 'vibrant colors', 'muted colors', 'monochrome', 'black and white', 'sepia', 'duotone',
    'complementary colors', 'warm palette', 'cool palette', 'earth tones', 'neon colors', 'iridescent',
    'gold and teal', 'red and black', 'jewel tones', 'desaturated', 'high contrast', 'limited palette',
    'rainbow colors', 'candy colors',
  ],
  composition: [
    'wide angle', 'close-up', 'macro', 'portrait', 'full body', 'aerial view', "bird's eye view", 'low angle',
    'symmetrical', 'centered composition', 'rule of thirds', 'panoramic', 'isometric view', 'fisheye',
    'bokeh', 'shallow depth of field', 'tilt-shift', 'long exposure', 'silhouette', 'minimal background',
    'detailed background', 'flat lay', 'dutch angle', 'establishing shot',
  ],
  mood: [
    'dreamy', 'whimsical', 'eerie', 'melancholic', 'serene', 'peaceful', 'cozy', 'epic', 'majestic',
    'mysterious', 'ethereal', 'nostalgic', 'playful', 'ominous', 'romantic', 'tranquil', 'chaotic',
    'futuristic', 'retro', 'vintage', 'magical', 'fantasy', 'cute', 'gritty', 'atmospheric', 'foggy', 'misty',
  ],
  quality: [
    'highly detailed', 'intricate', 'sharp focus', '4k', '8k', 'trending on artstation', 'award winning',
    'masterpiece', 'ultra realistic', 'smooth', 'elegant', 'clean lines', 'textured', 'painterly',
    'loose brushstrokes', 'thick impasto', 'fine linework', 'soft gradients', 'geometric shapes', 'ornate',
  ],
};

export const MODIFIER_CORPUS: string[] = [...new Set(Object.values(MODIFIER_CATEGORIES).flat())];
