import {
  MuscleMap,
  DEFAULT_BUILD,
  availableBuilds,
  type BodyBuild,
  type MuscleEventTarget,
  type BodyView,
  type Gender,
  type Theme,
  type Highlight,
  type MuscleGroup,
  type MuscleMapOptions,
} from 'js-rich-body-highlighter/lazy';

const frontHost = document.getElementById('map-front') as HTMLElement;
const backHost = document.getElementById('map-back') as HTMLElement;
const hoverName = document.getElementById('hover-name') as HTMLElement;
const presetList = document.getElementById('presets') as HTMLElement;

const notice = document.querySelector<HTMLElement>('.notice')!;

let gender: Gender = 'male';
let theme: Theme = 'light';
let build: BodyBuild = DEFAULT_BUILD;
let pinned: MuscleEventTarget | undefined;
let hovered: MuscleEventTarget | undefined;

// Three degrees of involvement per exercise (prime mover / synergist / stabilizer),
// capped at 70% so the richest blend never washes out the illustration.
const TIER = { primary: 70, secondary: 45, tertiary: 24 } as const;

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
  const out: Highlight[] = [];
  for (const group of active.primary) out.push({ group, intensity: TIER.primary });
  for (const group of active.secondary ?? []) out.push({ group, intensity: TIER.secondary });
  for (const group of active.tertiary ?? []) out.push({ group, intensity: TIER.tertiary });
  if (pinned) out.push({ id: pinned.id, intensity: 80, color: HOVER_COLOR });
  return out;
}

// Hovering tints the muscle a distinct blue (separate from the red preset
// highlight) and shows its name.
const HOVER_COLOR = '#2b6cff';

function options(view: BodyView): MuscleMapOptions {
  return {
    view,
    gender,
    build,
    theme,
    highlights: highlights(),
    hoverHighlight: true,
    hoverIntensity: 70,
    hoverColor: HOVER_COLOR,
    onMuscleEnter: (muscle) => {
      hovered = muscle;
      showName();
    },
    onMuscleLeave: () => {
      hovered = undefined;
      showName();
    },
    onMuscleClick: (muscle) => {
      pinned = pinned?.id === muscle.id ? undefined : muscle;
      sync();
    },
  };
}

const front = new MuscleMap(frontHost, options('front'));
const back = new MuscleMap(backHost, options('back'));

function showName(): void {
  const target = hovered ?? pinned;
  hoverName.textContent = target?.name ?? 'Select a muscle to pin it';
  hoverName.classList.toggle('on', !!target);
}

function sync(): void {
  MuscleMap.updateTogether([front, back], { gender, build, theme, highlights: highlights() });
  showName();
}

function message(text: string): void {
  notice.hidden = !text;
  notice.textContent = text;
}

document.addEventListener('musclemaperror', () => message('Could not load the selected body. Try again.'));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && pinned) {
    pinned = undefined;
    sync();
  }
});

function markSelected(group: HTMLElement, value: string): void {
  for (const button of group.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.value === value));
  }
}

for (const preset of PRESETS) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'chip';
  btn.dataset.value = preset.label;
  btn.textContent = preset.label;
  btn.addEventListener('click', () => {
    active = preset;
    pinned = undefined;
    markSelected(presetList, active.label);
    sync();
  });
  presetList.appendChild(btn);
}
markSelected(presetList, active.label);

const genders = document.getElementById('gender-seg')!;
const themes = document.getElementById('theme-seg')!;
const builds = document.getElementById('build-seg')!;

function updateControls(): void {
  markSelected(genders, gender);
  markSelected(themes, theme);
  markSelected(builds, build);
  document.body.classList.toggle('theme-light', theme === 'light');
}

function listBuilds(): void {
  builds.replaceChildren();
  for (const option of availableBuilds(gender)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.value = option;
    button.textContent = option.charAt(0).toUpperCase() + option.slice(1);
    button.onclick = () => {
      message('');
      build = option;
      updateControls();
      sync();
    };
    builds.appendChild(button);
  }
}

for (const button of genders.querySelectorAll('button')) {
  button.onclick = () => {
    const next = button.dataset.value as Gender;
    if (next !== gender) pinned = undefined;
    gender = next;
    if (availableBuilds(gender).includes(build)) {
      message('');
    } else {
      message(`No ${gender} ${build} available. Showing the ${DEFAULT_BUILD}.`);
      build = DEFAULT_BUILD;
    }
    listBuilds();
    updateControls();
    sync();
  };
}

for (const button of themes.querySelectorAll('button')) {
  button.onclick = () => {
    theme = button.dataset.value as Theme;
    updateControls();
    sync();
  };
}

listBuilds();
updateControls();
showName();
