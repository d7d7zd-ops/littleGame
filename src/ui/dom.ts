/** Tiny DOM helper shared by UI screens. */
export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** Button that doesn't let clicks fall through to the canvas. */
export const button = (cls: string, text: string, onClick: () => void): HTMLButtonElement => {
  const b = el('button', cls, text);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    // Don't keep keyboard focus: Enter/Space must never re-trigger a hidden button later.
    b.blur();
    onClick();
  });
  return b;
};
