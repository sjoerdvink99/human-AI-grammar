import type { HeritageSection, TaxonomyNode } from './types';

/** heritage_knowledge_1 — curated text about the diaolou of Kaiping, Guangdong. */
export const heritageKnowledge: HeritageSection[] = [
  {
    id: 'overview',
    title: 'What is a diaolou?',
    sceneId: 'village-fields',
    text:
      'Diaolou (碉楼) are multi-storey fortified towers found across the villages of Kaiping county in Guangdong province, in the Pearl River Delta of southern China. ' +
      'They rise above low village houses and paddy fields, combining the function of a refuge, a watchtower and a family residence. ' +
      'About 1,800 towers survive today, most of them built in the 1920s and 1930s with money sent home by emigrants working abroad.',
  },
  {
    id: 'origins',
    title: 'Origins in the Ming and Qing dynasties',
    sceneId: 'early-tower',
    text:
      'The earliest towers date back to the Ming dynasty. Yinglong Lou in Sanmenli village is traditionally regarded as the oldest surviving example: a squat, three-storey brick tower with thick walls and small openings. ' +
      'Early diaolou were simple, plain blocks built of rammed earth, stone or brick, intended as shelters for villagers during floods and raids.',
  },
  {
    id: 'bandits-floods',
    title: 'Bandits and floods',
    sceneId: 'night-watch',
    text:
      'Kaiping lies in a low, river-crossed basin that flooded often, and in the late Qing and Republican periods the area suffered from banditry and local unrest. ' +
      'Families whose relatives earned money overseas were especially targeted for kidnapping. ' +
      'Towers offered protection: iron doors and shutters, small windows, gun holes in the walls, and projecting corner turrets from which defenders could fire down along the walls.',
  },
  {
    id: 'emigration',
    title: 'Emigration and remittances',
    sceneId: 'remittance-letter',
    text:
      'From the mid-nineteenth century many men from Kaiping emigrated to North America, Southeast Asia and Australia, working on railways, in mines and in shops. ' +
      'They sent money and letters home (qiaopi), and many returned with savings and with impressions of foreign buildings. ' +
      'This remittance economy financed the tower-building boom of the 1920s and 1930s.',
  },
  {
    id: 'types',
    title: 'Three kinds of tower',
    sceneId: 'village-fields',
    text:
      'Communal towers (zhonglou) were funded jointly by several families as a shared refuge. ' +
      'Residential towers (julou) were built by single wealthy families and served as their home, with living rooms, bedrooms and an ancestral altar on the upper floors. ' +
      'Watch towers (genglou) stood at village entrances or on hills and were staffed by guards who used searchlights, alarms and signal flags to warn villages of danger.',
  },
  {
    id: 'materials',
    title: 'Building materials',
    sceneId: 'construction',
    text:
      'Builders used rammed earth, stone, green and red brick, and from the 1910s onward reinforced concrete made with imported cement and steel bars. ' +
      'Concrete towers could rise higher and have thinner walls; window shutters and doors were made of thick steel plate.',
  },
  {
    id: 'styles',
    title: 'Blending Chinese and Western forms',
    sceneId: 'construction',
    text:
      'The lower part of a diaolou is usually a plain, solid shaft with few openings. The upper storeys are where decoration concentrates: ' +
      'colonnaded loggias, balustrades, arches, domes, pediments and corner turrets inspired by Roman, Gothic, Baroque, Islamic and Art Deco buildings that emigrants saw abroad, ' +
      'often combined with Chinese roofs, couplets, and painted or carved motifs. Each tower is a personal mix rather than a copy of any one foreign style.',
  },
  {
    id: 'villages',
    title: 'Towers in their villages',
    sceneId: 'village-fields',
    text:
      'Diaolou are part of a cultural landscape: they stand among traditional houses laid out in rows, with a fish pond in front, a threshing ground, ancestral halls, and bamboo groves behind, surrounded by paddy fields. ' +
      'The towers are usually placed at the back or edges of the village so that their height protected the whole settlement.',
  },
  {
    id: 'ruishi',
    title: 'Ruishi Lou',
    sceneId: 'ruishi',
    text:
      'Ruishi Lou in Jinjiangli village was completed in the mid-1920s by a family whose fortune came from business in Hong Kong. ' +
      'At nine storeys it is often described as the tallest diaolou in Kaiping. Its upper levels carry an elaborate crown of arches, turrets, a pavilion and a small dome.',
  },
  {
    id: 'unesco',
    title: 'World Heritage',
    sceneId: 'today',
    text:
      'In 2007 "Kaiping Diaolou and Villages" was inscribed on the UNESCO World Heritage List. The inscription covers groups of towers in Sanmenli, Zili village, Majianglong and Jinjiangli. ' +
      'Many towers were abandoned after their families moved abroad; today conservation work, tourism and local museums try to keep the buildings and their stories alive.',
  },
  {
    id: 'conservation',
    title: 'Conservation and authenticity',
    sceneId: 'today',
    text:
      'Conservation aims to preserve the original fabric of each tower: its proportions, its plain lower shaft, its original window openings and steel shutters, and its distinctive upper decoration. ' +
      'Reconstructions or imaginative images should not add storeys, enlarge windows, or replace the tower with generic castles or pagodas.',
  },
];

/** heritage_taxonomy_1 — topic hierarchy over the knowledge sections. */
export const heritageTaxonomy: TaxonomyNode = {
  id: 'root',
  label: 'Kaiping Diaolou',
  children: [
    { id: 't-overview', label: 'Overview', sectionId: 'overview' },
    {
      id: 't-history',
      label: 'History',
      children: [
        { id: 't-origins', label: 'Origins', sectionId: 'origins' },
        { id: 't-bandits', label: 'Bandits and floods', sectionId: 'bandits-floods' },
        { id: 't-emigration', label: 'Emigration', sectionId: 'emigration' },
      ],
    },
    {
      id: 't-architecture',
      label: 'Architecture',
      children: [
        { id: 't-types', label: 'Tower types', sectionId: 'types' },
        { id: 't-materials', label: 'Materials', sectionId: 'materials' },
        { id: 't-styles', label: 'Styles', sectionId: 'styles' },
        { id: 't-ruishi', label: 'Ruishi Lou', sectionId: 'ruishi' },
      ],
    },
    {
      id: 't-landscape',
      label: 'Landscape',
      children: [{ id: 't-villages', label: 'Villages', sectionId: 'villages' }],
    },
    {
      id: 't-heritage',
      label: 'Heritage today',
      children: [
        { id: 't-unesco', label: 'World Heritage', sectionId: 'unesco' },
        { id: 't-conservation', label: 'Conservation', sectionId: 'conservation' },
      ],
    },
  ],
};

export function knowledgeAsText(): string {
  return heritageKnowledge.map((s) => `## ${s.title} [${s.id}]\n${s.text}`).join('\n\n');
}
