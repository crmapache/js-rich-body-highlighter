import { byId, caption, title } from './ui';
import { workouts } from './workouts';

/** The combobox keeps DOM focus. Arrows preview an option, Enter commits it. */
export function setupWorkoutPicker(choose: (index: number) => void) {
  const trigger = byId<HTMLButtonElement>('workout');
  const list = byId('workout-list');
  const picker = trigger.parentElement!;
  let selected = 0;
  let active = 0;
  let open = false;
  let search = '';
  let lastTyped = 0;

  const options = workouts.map(({ label, primary, secondary, tertiary }, index) => {
    const option = document.createElement('li');
    option.id = 'workout-' + index;
    option.setAttribute('role', 'option');
    option.setAttribute('aria-label', label);

    const preview = document.createElement('span');
    // The preview strip contains one square per preset in the order in workouts.ts.
    preview.className = 'preview';
    preview.style.backgroundPositionY = (index * 100) / (workouts.length - 1) + '%';
    const text = document.createElement('span');
    const muscles = [...primary, ...(secondary ?? []), ...(tertiary ?? [])].slice(0, 4);
    const detail = caption(title(muscles.join(', ')));
    detail.id = option.id + '-description';
    option.setAttribute('aria-describedby', detail.id);
    text.append(caption(label), detail);
    option.append(preview, text);
    option.insertAdjacentHTML(
      'beforeend',
      '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l5 5L20 7"/></svg>',
    );
    option.onclick = () => commit(index);
    list.append(option);
    return option;
  });

  function highlight(index: number) {
    options[active]!.removeAttribute('data-active');
    active = Math.min(options.length - 1, Math.max(0, index));
    const option = options[active]!;
    option.dataset.active = '';
    trigger.setAttribute('aria-activedescendant', option.id);
    // Scroll only the menu, keeping the figure and its controls in place.
    const top = option.offsetTop;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + option.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = top + option.offsetHeight - list.clientHeight;
    }
  }

  function position() {
    if (!open) return;
    const rect = picker.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const left = viewport?.offsetLeft ?? 0;
    const bottom = top + (viewport?.height ?? innerHeight);
    const width = viewport?.width ?? document.documentElement.clientWidth;
    if (rect.bottom < top || rect.top > bottom) return close();
    const below = bottom - rect.bottom;
    const above = rect.top - top;
    const up = above > below && below < list.scrollHeight + 20;
    list.classList.toggle('above', up);
    list.style.maxHeight = Math.max(0, (up ? above : below) - 24) + 'px';
    list.style.maxWidth = 'min(calc(100vw - 24px), ' + Math.max(0, width - 24) + 'px)';
    const centered =
      width < 520 ? left + (width - list.offsetWidth) / 2 : rect.left + (rect.width - list.offsetWidth) / 2;
    const x = Math.max(left + 12, Math.min(centered, left + width - list.offsetWidth - 12));
    list.style.left = x - rect.left - picker.clientLeft + 'px';
  }

  function show() {
    if (open) return;
    open = true;
    list.classList.add('loaded');
    trigger.focus({ preventScroll: true });
    trigger.setAttribute('aria-expanded', 'true');
    list.inert = false;
    list.setAttribute('aria-hidden', 'false');
    list.scrollTop = 0;
    position();
    highlight(selected);
  }

  function close() {
    if (!open) return;
    open = false;
    search = '';
    options[active]!.removeAttribute('data-active');
    trigger.removeAttribute('aria-activedescendant');
    trigger.setAttribute('aria-expanded', 'false');
    list.inert = true;
    list.setAttribute('aria-hidden', 'true');
  }

  function commit(index: number) {
    close();
    if (index !== selected) choose(index);
    trigger.focus({ preventScroll: true });
  }

  trigger.onclick = () => (open ? close() : show());
  trigger.onkeydown = event => {
    if (event.key === 'Tab') return close();
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.ctrlKey || event.metaKey) return;
    if (event.key.length !== 1) search = '';
    switch (event.key) {
      case 'Enter':
      case ' ':
        if (!event.repeat) open ? commit(active) : show();
        break;
      case 'ArrowDown':
      case 'ArrowUp':
        if (event.altKey && event.key === 'ArrowUp') close();
        else if (!open) show();
        else highlight(active + (event.key === 'ArrowDown' ? 1 : -1));
        break;
      case 'Home':
      case 'End':
        show();
        highlight(event.key === 'Home' ? 0 : options.length - 1);
        break;
      default: {
        if (event.altKey || event.key.length !== 1) return;
        const now = performance.now();
        const letter = event.key.toLowerCase();
        if (now - lastTyped > 650 || search === letter) search = '';
        lastTyped = now;
        const start = search ? active : (open ? active : selected) + 1;
        search += letter;
        for (let step = 0; step < workouts.length; step++) {
          const index = (start + step) % workouts.length;
          if (workouts[index]!.label.toLowerCase().startsWith(search)) {
            show();
            highlight(index);
            break;
          }
        }
      }
    }
    event.preventDefault();
  };
  list.onmousedown = event => event.preventDefault();
  function outside(event: Event) {
    const path = event.composedPath();
    if (!path.includes(trigger) && !path.includes(list)) close();
  }
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('focusin', outside);
  window.addEventListener('blur', close);
  window.addEventListener('scroll', position, { passive: true });
  window.addEventListener('resize', position);
  window.visualViewport?.addEventListener('resize', position);
  window.visualViewport?.addEventListener('scroll', position);

  return (index: number) => {
    selected = index;
    byId('workout-title').textContent = workouts[index]!.label;
    options.forEach((option, i) => option.setAttribute('aria-selected', String(index === i)));
  };
}
