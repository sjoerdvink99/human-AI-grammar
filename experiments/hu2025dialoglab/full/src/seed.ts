import { AVAILABLE_AVATARS } from './library';
import type { DesignDraft, Participant } from './types';

export const uid = (p: string) => `${p}-${Math.random().toString(36).slice(2, 8)}`;

export function newParticipant(avatarId: string, kind: Participant['kind'] = 'ai'): Participant {
  const av = AVAILABLE_AVATARS.find((a) => a.id === avatarId);
  return {
    id: uid('p'),
    avatarId,
    name: av?.label.replace(/ \(.*\)/, '') ?? 'Agent',
    kind,
    persona: '',
    verbosity: 'normal',
    assertiveness: 0.5,
    voice: '',
    pitch: 1,
    rate: 1.05,
  };
}

export function emptyDraft(): DesignDraft {
  return {
    id: uid('design'),
    title: 'Untitled conversation',
    selectedAvatarIds: [],
    selectedContentIds: [],
    participants: [],
    parties: [],
    scenes: [{ id: uid('scene'), name: 'Scene 1', placements: [], partyIds: [] }],
    flow: { nodes: [], edges: [] },
    customContent: [],
  };
}

/** A small example design so the toolkit can be tried immediately. */
export function demoDraft(): DesignDraft {
  const ada: Participant = { ...newParticipant('av-ada'), id: 'p-ada', persona: 'product lead who moderates meetings, keeps things on track, upbeat', assertiveness: 0.7, pitch: 1.1 };
  const ben: Participant = { ...newParticipant('av-ben'), id: 'p-ben', persona: 'senior engineer, skeptical of deadlines, dry humour', verbosity: 'brief', assertiveness: 0.6, pitch: 0.85 };
  const chen: Participant = { ...newParticipant('av-chen'), id: 'p-chen', persona: 'marketing manager, enthusiastic about growth, data-driven', verbosity: 'normal', assertiveness: 0.5 };
  const fay: Participant = { ...newParticipant('av-fay', 'human'), id: 'p-fay', name: 'Fay', persona: 'new team member from customer support who knows user complaints well' };
  return {
    id: 'design-demo',
    title: 'Product launch meeting',
    selectedAvatarIds: ['av-ada', 'av-ben', 'av-chen', 'av-fay'],
    selectedContentIds: ['ct-roadmap', 'ct-sales'],
    participants: [ada, ben, chen, fay],
    parties: [
      { id: 'party-team', name: 'Team meeting', memberIds: ['p-ada', 'p-ben', 'p-chen', 'p-fay'], rule: 'moderator', moderatorId: 'p-ada' },
      { id: 'party-side', name: 'Hallway chat', memberIds: ['p-ben', 'p-chen', 'p-fay'], rule: 'random' },
    ],
    scenes: [
      {
        id: 'scene-room',
        name: 'Meeting room',
        partyIds: ['party-team'],
        placements: [
          { id: 'pl1', type: 'content', refId: 'ct-roadmap', x: 0.5, y: 0.2 },
          { id: 'pl2', type: 'participant', refId: 'p-ada', x: 0.2, y: 0.62 },
          { id: 'pl3', type: 'participant', refId: 'p-ben', x: 0.4, y: 0.78 },
          { id: 'pl4', type: 'participant', refId: 'p-chen', x: 0.6, y: 0.78 },
          { id: 'pl5', type: 'participant', refId: 'p-fay', x: 0.8, y: 0.62 },
        ],
      },
      {
        id: 'scene-hall',
        name: 'Hallway',
        partyIds: ['party-side'],
        placements: [
          { id: 'pl6', type: 'content', refId: 'ct-sales', x: 0.75, y: 0.25 },
          { id: 'pl7', type: 'participant', refId: 'p-ben', x: 0.25, y: 0.7 },
          { id: 'pl8', type: 'participant', refId: 'p-chen', x: 0.5, y: 0.7 },
          { id: 'pl9', type: 'participant', refId: 'p-fay', x: 0.75, y: 0.7 },
        ],
      },
    ],
    flow: {
      startId: 'sn1',
      nodes: [
        { id: 'sn1', sceneId: 'scene-room', x: 20, y: 40, settings: { topic: 'kick-off and agenda for the beta launch', turns: 3, style: 'friendly, brisk', goal: 'agree on what to discuss' } },
        { id: 'sn2', sceneId: 'scene-room', x: 220, y: 40, settings: { topic: 'is the Q1 beta date on the roadmap realistic?', turns: 5, style: 'candid debate', goal: 'surface risks and reach a decision' } },
        { id: 'sn3', sceneId: 'scene-hall', x: 420, y: 40, settings: { topic: 'what the Q3 sales dip means for launch messaging', turns: 4, style: 'casual, informal', goal: 'share honest opinions' } },
      ],
      edges: [
        { from: 'sn1', to: 'sn2' },
        { from: 'sn2', to: 'sn3' },
      ],
    },
    customContent: [],
  };
}
