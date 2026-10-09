// default_guidelines_1: instruction record* — general UI design guidelines, written for this app.
export const DEFAULT_GUIDELINES = [
  { id: 'dg1', title: 'Show system status', description: 'The interface keeps people informed about what is happening (loading, saved, selected, errors) through timely, visible feedback.', source: 'General usability practice' },
  { id: 'dg2', title: 'Speak the user\'s language', description: 'Labels, icons and messages use words and concepts familiar to the intended users rather than internal or technical jargon.', source: 'General usability practice' },
  { id: 'dg3', title: 'Consistency', description: 'Similar elements look and behave the same way, and follow platform conventions people already know.', source: 'General usability practice' },
  { id: 'dg4', title: 'Clear visual hierarchy', description: 'The most important information and the primary action stand out through size, weight, color and position; secondary content recedes.', source: 'Visual design' },
  { id: 'dg5', title: 'Recognizable affordances', description: 'Interactive elements look interactive (buttons, links, inputs) and non-interactive elements do not.', source: 'Interaction design' },
  { id: 'dg6', title: 'Prevent and recover from errors', description: 'The design avoids error-prone situations, asks for confirmation before destructive actions, and explains how to recover.', source: 'General usability practice' },
  { id: 'dg7', title: 'Recognition over recall', description: 'Options, actions and needed information are visible or easy to retrieve instead of relying on the user\'s memory.', source: 'General usability practice' },
  { id: 'dg8', title: 'Minimal clutter', description: 'Each screen contains only what is relevant to the current task; extra content competes with what matters.', source: 'Visual design' },
  { id: 'dg9', title: 'Alignment, grouping and spacing', description: 'Related items are grouped and aligned; whitespace separates unrelated groups so the structure is easy to scan.', source: 'Visual design' },
  { id: 'dg10', title: 'Legible text and sufficient contrast', description: 'Text is large enough and contrasts sufficiently with its background (e.g. WCAG AA 4.5:1 for body text).', source: 'Accessibility' },
  { id: 'dg11', title: 'Adequate target size', description: 'Touch and click targets are large enough and spaced to avoid accidental activation.', source: 'Accessibility' },
  { id: 'dg12', title: 'Efficient paths for the main task', description: 'The steps needed to complete the primary task are few, obvious and in a logical order.', source: 'Task analysis' },
];
