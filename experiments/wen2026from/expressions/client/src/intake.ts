// Process 1, steps 1-6: the conversation in which model_1 asks and the person answers.
//   support_need → [model_1 generate]~ environment_question → [human specify] environment_preference
//   → [model_1 generate]~ sound_question → [human specify] sound_preference
//   → [model_1 generate]~ companion_question → [human specify] companion_preference
import { api } from './api.ts';
import { state } from './state.ts';
import { h } from './ui.ts';
import type { QuestionKind } from '../../shared/types.ts';

const PREF_KEY = {
  environment: 'environment_preference',
  sound: 'sound_preference',
  companion: 'companion_preference',
} as const;
const QUESTION_KEY = {
  environment: 'environment_question',
  sound: 'sound_question',
  companion: 'companion_question',
} as const;
const ORDER: QuestionKind[] = ['environment', 'sound', 'companion'];

const PLACEHOLDER: Record<QuestionKind, string> = {
  environment: 'e.g. a quiet beach at sunset…',
  sound: 'e.g. soft waves and a little wind…',
  companion: 'e.g. a sleepy cat, or no companion…',
};

export function mountIntake(root: HTMLElement, onComplete: () => void) {
  const log = h('div', { class: 'chat-log', 'aria-live': 'polite' });
  const form = h('form', { class: 'chat-form' });
  root.append(
    h('h2', {}, 'Tell me what you need'),
    h('p', { class: 'muted' }, 'A few questions, then your sanctuary is built for you.'),
    log,
    form,
  );

  const bubble = (who: 'guide' | 'you', text: string) => {
    const b = h('div', { class: `bubble ${who}` }, text);
    log.append(b);
    log.scrollTop = log.scrollHeight;
    return b;
  };

  const showInput = (placeholder: string, submitLabel: string, onSubmit: (text: string) => void) => {
    form.replaceChildren();
    const ta = h('textarea', { rows: '3', placeholder, required: true, maxlength: '2000' });
    const btn = h('button', { type: 'submit', class: 'primary' }, submitLabel);
    form.append(ta, btn);
    form.onsubmit = (e) => {
      e.preventDefault();
      const text = ta.value.trim();
      if (!text) return;
      form.replaceChildren();
      onSubmit(text);
    };
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        form.requestSubmit();
      }
    });
    ta.focus();
  };

  // [model_1 generate]~ — question for `kind`, built only from the representations in the current state.
  const ask = async (kind: QuestionKind) => {
    const p = state.p1;
    const pending = bubble('guide', '…');
    pending.classList.add('loading');
    try {
      const question = await api.question({
        kind,
        support_need: p.support_need!,
        environment_preference: kind !== 'environment' ? p.environment_preference : undefined,
        sound_preference: kind === 'companion' ? p.sound_preference : undefined,
      });
      state.p1[QUESTION_KEY[kind]] = question;
      pending.classList.remove('loading');
      pending.textContent = question;
      const again = h(
        'button',
        {
          type: 'button',
          class: 'link',
          onclick: () => {
            pending.remove();
            void ask(kind);
          },
        },
        'Ask differently',
      );
      pending.append(h('div', { class: 'bubble-actions' }, again));
      // [human specify] → *_preference
      showInput(PLACEHOLDER[kind], 'Answer', (answer) => {
        again.remove();
        state.p1[PREF_KEY[kind]] = answer;
        bubble('you', answer);
        const next = ORDER[ORDER.indexOf(kind) + 1];
        if (next) void ask(next);
        else {
          form.append(h('p', { class: 'muted' }, 'Thank you. Building your sanctuary…'));
          onComplete();
        }
      });
    } catch (e) {
      pending.classList.remove('loading');
      pending.classList.add('error');
      pending.textContent = `Something went wrong: ${(e as Error).message}`;
      pending.append(
        h('div', { class: 'bubble-actions' }, h('button', { type: 'button', class: 'link', onclick: () => { pending.remove(); void ask(kind); } }, 'Try again')),
      );
    }
  };

  // Starting representation: support_need_1
  showInput('What would you like support with right now? e.g. "I feel anxious before my exam tomorrow."', 'Begin', (need) => {
    state.p1.support_need = need;
    bubble('you', need);
    void ask('environment');
  });
}
