export const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function caption(text: string): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = /[\p{Lu}\p{Nd}]/u.test(text) ? 'cap' : 'cap lower';
  span.textContent = text;
  return span;
}

export function title(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1).replaceAll('_', ' ');
}

/** Keep the focused button when the set of available choices stays the same. */
export function choices<T extends string>(
  id: string,
  values: readonly T[],
  choose: (value: T) => void,
  name: (value: T) => string = title,
) {
  const group = byId(id);
  const buttons = values.map(value => {
    const button = document.createElement('button');
    button.dataset.value = value;
    button.append(caption(name(value)));
    button.onclick = () => choose(value);
    return button;
  });
  group.replaceChildren(...buttons);
  return (value: T) => {
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.value === value));
  };
}

let timer: number;
export function message(text: string): void {
  const notice = byId('notice');
  clearTimeout(timer);
  notice.hidden = false;
  notice.textContent = text;
  timer = window.setTimeout(() => {
    notice.hidden = true;
  }, 3500);
}

export function copyButton(button: string, source: string): void {
  byId(button).onclick = async () => {
    const node = byId(source);
    try {
      await navigator.clipboard.writeText(node.textContent ?? '');
      message('Copied to clipboard');
    } catch {
      const selection = window.getSelection();
      selection?.selectAllChildren(node);
      message('Use the Copy command to copy the selected text.');
    }
  };
}

// Programmatic focus (for example after removing a chip) follows the input
// method that caused it, even when the browser treats a tap as :focus-visible.
export function setupInput(): void {
  const root = document.documentElement;
  document.addEventListener(
    'keydown',
    event => {
      if (!event.metaKey && !event.ctrlKey && !event.altKey) root.dataset.input = 'keyboard';
    },
    true,
  );
  document.addEventListener(
    'pointerdown',
    () => {
      root.dataset.input = 'pointer';
    },
    true,
  );
  document.addEventListener(
    'pointermove',
    event => {
      if (event.pointerType === 'mouse' && !event.buttons && root.dataset.input !== 'mouse') {
        root.dataset.input = 'mouse';
      }
    },
    true,
  );
}
