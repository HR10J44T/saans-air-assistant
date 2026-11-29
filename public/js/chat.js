import { api } from './api.js';
import { byId, el } from './dom.js';
import { appendChat } from './render.js';

/**
 * "Ask Saans" chat. Questions are answered in the context of the last built plan.
 * @param {() => object | null} getProfile returns the profile of the current plan
 */
export function initChat(getProfile) {
  const form = byId('chat-form');
  const input = /** @type {HTMLInputElement} */ (byId('chat-input'));
  const button = /** @type {HTMLButtonElement} */ (byId('chat-btn'));

  /** @param {string} question */
  async function ask(question) {
    const message = question.trim();
    const profile = getProfile();
    if (!message || !profile) return;

    appendChat('user', message);
    input.value = '';
    button.disabled = true;
    const pending = el('p', { className: 'msg bot', 'aria-hidden': 'true' }, [
      el('span', { className: 'spinner' }),
      'Thinking…',
    ]);
    byId('chat-log').append(pending);
    try {
      const { answer } = await api.chat(profile, message);
      appendChat('bot', answer);
    } catch (err) {
      appendChat('error', err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      pending.remove();
      button.disabled = false;
      input.focus();
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    ask(input.value);
  });
  for (const chip of byId('chat-suggestions').querySelectorAll('button[data-q]')) {
    chip.addEventListener('click', () =>
      ask(chip instanceof HTMLElement ? (chip.dataset.q ?? '') : ''),
    );
  }
}
