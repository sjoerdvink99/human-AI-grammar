/**
 * integration_examples: artifact language*
 * Eight curated few-shot examples showing how to integrate one modifier into a prompt without redundancy.
 */
export interface IntegrationExample {
  prompt: string;
  modifier: string;
  result: string;
}

export const INTEGRATION_EXAMPLES: IntegrationExample[] = [
  {
    prompt: 'a lighthouse on a rocky cliff at night, stormy sea, oil painting, dramatic lighting',
    modifier: 'by J. M. W. Turner',
    result: 'a lighthouse on a rocky cliff at night, stormy sea, oil painting by J. M. W. Turner, dramatic lighting',
  },
  {
    prompt: 'a red fox curled up asleep in a snowy forest, watercolor, soft lighting',
    modifier: 'pastel colors',
    result: 'a red fox curled up asleep in a snowy forest, watercolor, soft lighting, pastel colors',
  },
  {
    prompt: 'a futuristic city skyline with flying cars, neon lighting, cyberpunk, highly detailed',
    modifier: 'synthwave',
    result: 'a futuristic city skyline with flying cars, neon lighting, cyberpunk synthwave, highly detailed',
  },
  {
    prompt: 'portrait of an old fisherman with a weathered face, charcoal drawing, high contrast',
    modifier: 'black and white',
    result: 'portrait of an old fisherman with a weathered face, black and white charcoal drawing, high contrast',
  },
  {
    prompt: 'a cozy reading nook with a cat and a pile of books, warm palette, digital painting',
    modifier: 'golden hour',
    result: 'a cozy reading nook with a cat and a pile of books bathed in golden hour light, warm palette, digital painting',
  },
  {
    prompt: 'a hot air balloon festival over green hills, vibrant colors, wide angle photograph',
    modifier: 'aerial view',
    result: 'aerial view of a hot air balloon festival over green hills, vibrant colors, wide angle photograph',
  },
  {
    prompt: 'an ancient temple overgrown with vines, misty jungle, concept art, volumetric lighting',
    modifier: 'god rays',
    result: 'an ancient temple overgrown with vines, misty jungle, concept art, volumetric lighting with god rays',
  },
  {
    prompt: 'a koi pond with lotus flowers, ukiyo-e, flat colors',
    modifier: 'by Katsushika Hokusai',
    result: 'a koi pond with lotus flowers, ukiyo-e by Katsushika Hokusai, flat colors',
  },
];
