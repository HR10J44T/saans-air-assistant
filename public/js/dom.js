/**
 * Tiny DOM helper. Text is always set via textContent, never innerHTML, so content from
 * the API or the AI model cannot inject markup or scripts (XSS-safe by construction).
 *
 * @param {string} tag
 * @param {Record<string, string | number | boolean | undefined>} [attrs]
 * @param {(Node | string | null | undefined | false)[] | Node | string} [children]
 */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (name === 'text') node.textContent = String(value);
    else if (name === 'className') node.className = String(value);
    else node.setAttribute(name, value === true ? '' : String(value));
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

/** @param {string} id */
export const byId = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

/**
 * Show a status message, optionally as an error or with a busy spinner.
 * @param {HTMLElement} node
 * @param {string} message
 * @param {{ error?: boolean, busy?: boolean }} [options]
 */
export function setStatus(node, message, { error = false, busy = false } = {}) {
  node.replaceChildren(
    ...(busy ? [el('span', { className: 'spinner', 'aria-hidden': 'true' })] : []),
    message,
  );
  node.classList.toggle('is-error', error);
}
