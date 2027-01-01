import {
  MuscleMap,
  DEFAULT_BUILD,
  availableBuilds,
  createColorScale,
  type BodyBuild,
  type Crop,
  type Gender,
  type Highlight,
  type MapOptions,
  type MuscleGroup,
  type TargetBy,
  type Theme,
} from 'js-rich-body-highlighter/lazy';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const notice = document.querySelector<HTMLElement>('.notice')!;

type CropChoice = 'body' | 'upper' | 'lower' | 'selected';
type Extra = 'tooltip' | 'outline' | 'fade';

const state = {
  gender: 'male' as Gender,
  build: DEFAULT_BUILD as BodyBuild,
  theme: 'light' as Theme,
  view: 'both' as NonNullable<MapOptions['view']>,
  crop: 'body' as CropChoice,
  color: 'single' as 'single' | 'scale',
  targetBy: 'group' as TargetBy,
  extras: new Set<Extra>(['tooltip', 'fade']),
};

// Three degrees of involvement per exercise (prime mover / synergist / stabilizer),
// capped at 70% so the richest blend never washes out the illustration.
const TIER = { primary: 70, secondary: 45, tertiary: 24 } as const;
// A scale is painted at full strength, so there the whole range is free.
const SCALE_TIER = { primary: 100, secondary: 50, tertiary: 10 } as const;
const SCALE = ['#ffe08a', '#f8961e', '#d00000'];

interface Preset {
  label: string;
  primary: MuscleGroup[];
  secondary?: MuscleGroup[];
  tertiary?: MuscleGroup[];
}

// The same muscle groups work across builds, views and genders.
const PRESETS: Preset[] = [
  { label: 'Full body', primary: ['chest', 'lats', 'quads', 'glutes'], secondary: ['shoulders', 'upper_back', 'hamstrings', 'adductors', 'abs'], tertiary: ['neck', 'biceps', 'triceps', 'forearms', 'lower_back', 'obliques', 'serratus', 'hip_flexors', 'calves', 'tibialis'] },
  { label: 'Push', primary: ['chest'], secondary: ['shoulders', 'triceps'], tertiary: ['serratus'] },
  { label: 'Pull', primary: ['lats'], secondary: ['upper_back', 'biceps'], tertiary: ['forearms'] },
  { label: 'Legs', primary: ['quads', 'glutes'], secondary: ['hamstrings', 'adductors'], tertiary: ['hip_flexors', 'calves', 'tibialis'] },
  { label: 'Chest + Triceps', primary: ['chest'], secondary: ['triceps'], tertiary: ['shoulders'] },
  { label: 'Back + Biceps', primary: ['lats'], secondary: ['upper_back', 'biceps'], tertiary: ['lower_back', 'forearms'] },
  { label: 'Shoulders + Arms', primary: ['shoulders'], secondary: ['biceps', 'triceps'], tertiary: ['forearms'] },
  { label: 'Core', primary: ['abs'], secondary: ['obliques'], tertiary: ['serratus', 'lower_back', 'hip_flexors'] },
  { label: 'Upper body', primary: ['chest', 'lats'], secondary: ['shoulders', 'upper_back'], tertiary: ['biceps', 'triceps', 'forearms'] },
];

let active: Preset = PRESETS[0]!;

function highlights(): Highlight[] {
  const tiers = state.color === 'scale' ? SCALE_TIER : TIER;
  return (['primary', 'secondary', 'tertiary'] as const).flatMap((tier) =>
    (active[tier] ?? []).map((group) => ({ group, intensity: tiers[tier] })));
}

/** Zoom in on the picked muscles, or stay on the whole body until there are any. */
function crop(): Crop {
  if (state.crop !== 'selected') return state.crop;
  const selected = map?.getSelection() ?? [];
  return selected.length ? selected : 'body';
}

/** Everything the controls decide. The code sample prints this very object. */
function options(): MapOptions {
  const ink = state.theme === 'light' ? '#161a22' : '#ffffff';
  const scale = state.color === 'scale';
  return {
    view: state.view,
    gender: state.gender,
    build: state.build,
    theme: state.theme,
    crop: crop(),
    highlights: highlights(),
    colorScale: scale ? SCALE : undefined,
    // A tint would hide the color that carries the data.
    hoverIntensity: scale ? 0 : 60,
    hoverColor: scale ? undefined : '#2b6cff',
    hoverOutline: scale ? ink : undefined,
    outline: state.extras.has('outline') ? ink : undefined,
    outlineWidth: state.extras.has('outline') ? 1.5 : undefined,
    selection: 'multiple',
    targetBy: state.targetBy,
    tooltip: state.extras.has('tooltip') || undefined,
    transitionDuration: state.extras.has('fade') ? 250 : undefined,
  };
}

let map: MuscleMap | undefined;
map = new MuscleMap(element('map'), { ...options(), onSelectionChange: () => sync() });

// --- what is on screen ------------------------------------------------------

function toCode(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(toCode).join(', ')}]`;
  if (value && typeof value === 'object') {
    return `{ ${Object.entries(value).map(([key, entry]) => `${key}: ${toCode(entry)}`).join(', ')} }`;
  }
  return typeof value === 'string' ? `'${value}'` : String(value);
}

function code(): string {
  const lines = Object.entries(options()).filter(([, value]) => value !== undefined).map(([key, value]) => {
    if (key !== 'highlights') return `  ${key}: ${toCode(value)},`;
    return [`  highlights: [`, ...(value as Highlight[]).map((entry) => `    ${toCode(entry)},`), `  ],`].join('\n');
  });
  return [
    `import { MuscleMap } from 'js-rich-body-highlighter/lazy';`, '',
    `const map = new MuscleMap(container, {`, ...lines,
    `  onSelectionChange: (selected) => console.log(selected),`, `});`,
  ].join('\n');
}

function message(text: string): void {
  notice.hidden = !text;
  notice.textContent = text;
}

function press(group: HTMLElement, pressed: (value: string) => boolean): void {
  for (const button of group.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(pressed(button.dataset.value!)));
  }
}

function sync(): void {
  map!.update(options());

  press(element('gender-seg'), (value) => value === state.gender);
  press(element('build-seg'), (value) => value === state.build);
  press(element('theme-seg'), (value) => value === state.theme);
  press(element('view-seg'), (value) => value === state.view);
  press(element('crop-seg'), (value) => value === state.crop);
  press(element('color-seg'), (value) => value === state.color);
  press(element('target-seg'), (value) => value === state.targetBy);
  press(element('extra-seg'), (value) => state.extras.has(value as Extra));
  press(element('presets'), (value) => value === active.label);
  document.body.classList.toggle('theme-light', state.theme === 'light');
  element('legend').hidden = state.color !== 'scale';

  const names = map!.getTargets().filter((target) => target.selected).map((target) => target.label);
  const hidden = map!.getSelection().length - names.length;
  const text = [...names, hidden > 0 && `${hidden} on the other view`].filter(Boolean).join(' · ');
  element('picked').textContent = text || 'Select any muscle';
  element('picked').classList.toggle('on', !!text);
  element('clear').hidden = !text;
  element('code').textContent = code();
}

// --- controls ---------------------------------------------------------------

function choose<K extends 'view' | 'crop' | 'color' | 'targetBy' | 'theme'>(id: string, key: K): void {
  element(id).addEventListener('click', (event) => {
    const value = (event.target as HTMLElement).closest('button')?.dataset.value;
    if (!value) return;
    state[key] = value as (typeof state)[K];
    sync();
  });
}

choose('view-seg', 'view');
choose('crop-seg', 'crop');
choose('color-seg', 'color');
choose('target-seg', 'targetBy');
choose('theme-seg', 'theme');

element('extra-seg').addEventListener('click', (event) => {
  const value = (event.target as HTMLElement).closest('button')?.dataset.value as Extra | undefined;
  if (!value) return;
  if (!state.extras.delete(value)) state.extras.add(value);
  sync();
});

for (const preset of PRESETS) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chip';
  button.dataset.value = preset.label;
  button.textContent = preset.label;
  button.addEventListener('click', () => {
    active = preset;
    map!.clearSelection();
    sync();
  });
  element('presets').append(button);
}

function listBuilds(): void {
  element('build-seg').replaceChildren(...availableBuilds(state.gender).map((build) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.value = build;
    button.textContent = build.charAt(0).toUpperCase() + build.slice(1);
    button.onclick = () => {
      message('');
      state.build = build;
      sync();
    };
    return button;
  }));
}

for (const button of element('gender-seg').querySelectorAll('button')) {
  button.onclick = () => {
    state.gender = button.dataset.value as Gender;
    if (availableBuilds(state.gender).includes(state.build)) {
      message('');
    } else {
      message(`No ${state.gender} ${state.build} available. Showing the ${DEFAULT_BUILD}.`);
      state.build = DEFAULT_BUILD;
    }
    listBuilds();
    sync();
  };
}

element('clear').onclick = () => map!.clearSelection();

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') map!.clearSelection();
});

document.addEventListener('musclemaperror', () => message('Could not load the selected body. Try again.'));

element('copy').onclick = async () => {
  await navigator.clipboard.writeText(code());
  element('copy').textContent = 'Copied';
  setTimeout(() => { element('copy').textContent = 'Copy'; }, 1500);
};

element('save').onclick = async () => {
  try {
    const png = await map!.exportPng({ background: state.theme === 'light' ? '#ffffff' : '#10131a' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(png);
    link.download = 'muscle-map.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  } catch {
    message('Could not save the picture. Try again.');
  }
};

// The legend takes its colors from the same function as the map.
const scale = createColorScale(SCALE);
document.querySelector<HTMLElement>('.legend-bar')!.style.background =
  `linear-gradient(to right, ${[0, 25, 50, 75, 100].map(scale).join(', ')})`;

listBuilds();
sync();
void map.ready.then(sync);
