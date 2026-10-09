import type { AgentSettings, DesignDraft, PartySettings, Scene, SnippetSettings } from '../shared/types.ts';
import { avatarById } from './assets.ts';

export const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 9)}`;

export function emptyDraft(): DesignDraft {
  return {
    name: 'Untitled conversation',
    humanName: 'Guest',
    selectedAvatarIds: [],
    selectedContentIds: [],
    scenes: [],
    agentSettings: [],
    partySettings: [],
    flow: { startNodeId: null, nodes: [], edges: [] },
    snippetSettings: [],
  };
}

export function defaultAgent(avatarId: string): AgentSettings {
  return {
    avatarId,
    name: avatarById(avatarId)?.name ?? avatarId,
    role: 'participant',
    persona: '',
    speakingStyle: 'warm and concise',
    voiceName: '',
    rate: 1,
    pitch: 1,
  };
}
export function defaultParty(sceneId: string): PartySettings {
  return { sceneId, topic: '', groupGoal: '', humanRole: 'participant', turnTaking: 'mention_first' };
}
export function defaultSnippet(nodeId: string, title: string): SnippetSettings {
  return { nodeId, title, goal: '', opening: '', maxTurns: 6, endCondition: '' };
}
export function newScene(name: string): Scene {
  return { id: uid('scene'), name, backgroundId: null, placements: [], version: 1 };
}

/** A small ready-made design so the runtime can be tried immediately. */
export function exampleDraft(): DesignDraft {
  const s1: Scene = {
    id: 'scene_cafe',
    name: 'Café chat',
    backgroundId: 'bg_cafe',
    version: 1,
    placements: [
      { uid: 'p1', itemId: 'av_maya', kind: 'avatar', x: 0.28, y: 0.62, scale: 1 },
      { uid: 'p2', itemId: 'av_theo', kind: 'avatar', x: 0.72, y: 0.62, scale: 1 },
      { uid: 'p3', itemId: 'prop_round_table', kind: 'prop', x: 0.5, y: 0.8, scale: 1 },
      { uid: 'p4', itemId: 'prop_coffee', kind: 'prop', x: 0.46, y: 0.68, scale: 0.5 },
    ],
  };
  const s2: Scene = {
    id: 'scene_park',
    name: 'Walk in the park',
    backgroundId: 'bg_park',
    version: 1,
    placements: [
      { uid: 'p5', itemId: 'av_maya', kind: 'avatar', x: 0.3, y: 0.62, scale: 1 },
      { uid: 'p6', itemId: 'av_theo', kind: 'avatar', x: 0.55, y: 0.62, scale: 1 },
      { uid: 'p7', itemId: 'av_ines', kind: 'avatar', x: 0.78, y: 0.62, scale: 1 },
    ],
  };
  return {
    name: 'Car-free downtown debate',
    humanName: 'Guest',
    selectedAvatarIds: ['av_maya', 'av_theo', 'av_ines'],
    selectedContentIds: ['bg_cafe', 'bg_park', 'prop_round_table', 'prop_coffee'],
    scenes: [s1, s2],
    agentSettings: [
      { ...defaultAgent('av_maya'), role: 'facilitator', persona: 'A friendly urban planner who keeps the discussion moving and makes sure everyone is heard.' },
      { ...defaultAgent('av_theo'), role: 'skeptic', persona: 'A small-business owner worried that fewer cars means fewer customers.', speakingStyle: 'direct, a bit gruff' },
      { ...defaultAgent('av_ines'), role: 'advocate', persona: 'A cyclist and parent who wants safer, quieter streets for kids.', speakingStyle: 'enthusiastic' },
    ],
    partySettings: [
      { sceneId: 'scene_cafe', topic: 'Should the town centre become car-free?', groupGoal: 'Surface the strongest argument on each side.', humanRole: 'a resident who has not made up their mind', turnTaking: 'mention_first' },
      { sceneId: 'scene_park', topic: 'What a car-free centre would look like in practice', groupGoal: 'Agree on one concrete compromise.', humanRole: 'a resident', turnTaking: 'round_robin' },
    ],
    flow: {
      startNodeId: 'n1',
      nodes: [
        { id: 'n1', sceneId: 'scene_cafe', x: 40, y: 40 },
        { id: 'n2', sceneId: 'scene_park', x: 280, y: 40 },
      ],
      edges: [{ id: 'e1', from: 'n1', to: 'n2', condition: '' }],
    },
    snippetSettings: [
      { nodeId: 'n1', title: 'Opening positions', goal: 'Each side states its main concern; invite the guest to share theirs.', opening: 'Maya welcomes everyone and asks the guest what they think.', maxTurns: 6, endCondition: 'both positions are clear' },
      { nodeId: 'n2', title: 'Finding a compromise', goal: 'Work toward one concrete compromise everyone can accept.', opening: 'Maya suggests walking through the park to imagine the change.', maxTurns: 6, endCondition: 'a compromise is named' },
    ],
  };
}
