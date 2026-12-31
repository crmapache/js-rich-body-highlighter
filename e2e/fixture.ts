import { availableBuilds } from 'js-rich-body-highlighter/lazy';
import type { BodyBuild, BodyView, Gender, MuscleEventTarget, Theme } from 'js-rich-body-highlighter/lazy';

export interface Selection {
  gender: Gender;
  build: BodyBuild;
  view: BodyView;
  theme: Theme;
}

export const initial: Selection = {
  gender: 'female', build: 'mesomorph', view: 'back', theme: 'light',
};

export const options = {
  width: 360,
  highlights: [{ group: 'quads', intensity: 50 }, { group: 'glutes', intensity: 50 }],
  hoverIntensity: 85,
  onMuscleEnter(m: MuscleEventTarget) {
    document.getElementById('hover')!.textContent = JSON.stringify(m);
  },
  onMuscleLeave() {
    document.getElementById('hover')!.textContent = '';
  },
  onMuscleClick(m: MuscleEventTarget) {
    document.getElementById('out')!.textContent = JSON.stringify(m);
  },
};

// These controls change props on the mounted instance in every framework.
export function controls(update: (selection: Selection) => void) {
  const panel = document.createElement('div');
  panel.innerHTML = `
    <select id="body" aria-label="Body"></select>
    <button id="toggle">Toggle view</button>
    <button id="theme">Toggle theme</button>
    <pre id="hover" style="height:1.2em"></pre>
    <pre id="out" style="height:1.2em"></pre>
  `;
  const select = panel.querySelector('select')!;
  const people = new Map<string, Pick<Selection, 'gender' | 'build'>>();
  for (const gender of ['female', 'male'] as const) {
    for (const build of availableBuilds(gender)) {
      const key = `${gender}-${build}`;
      people.set(key, { gender, build });
      select.add(new Option(`${gender} ${build}`, key));
    }
  }
  let current = initial;
  select.value = `${current.gender}-${current.build}`;
  function set(next: Partial<Selection>) {
    current = { ...current, ...next };
    document.getElementById('out')!.textContent = '';
    update(current);
  }
  select.onchange = () => set(people.get(select.value)!);
  panel.querySelector('#toggle')!.addEventListener('click', () =>
    set({ view: current.view === 'back' ? 'front' : 'back' }),
  );
  panel.querySelector('#theme')!.addEventListener('click', () =>
    set({ theme: current.theme === 'light' ? 'dark' : 'light' }),
  );
  document.body.prepend(panel);
  return () => panel.remove();
}
