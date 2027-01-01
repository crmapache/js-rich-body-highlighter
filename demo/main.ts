import {
  MuscleMap,
  DEFAULT_BUILD,
  DEFAULT_GENDER,
  DEFAULT_VIEW,
  DEFAULT_THEME,
  DEFAULT_BLEND_MODE,
  availableBuilds,
  type BodyBuild,
  type BodyView,
  type Crop,
  type Gender,
  type MapOptions,
  type MuscleTarget,
  type Theme,
} from 'js-rich-body-highlighter/lazy';
import { version } from '../package.json';
import { setupCamera } from './camera';
import { setupExamples } from './examples';
import { setupLabels } from './labels';
import { byId, caption, choices, message, setupInput, title } from './ui';
import { setupWorkoutPicker } from './workout-picker';
import { flatScale, intensityOf, nextLevel, sample, setLoad, workouts, type Load } from './workouts';

interface Body {
  gender: Gender;
  view: BodyView;
  build: BodyBuild;
  theme: Theme;
}

setupInput();
let workout = 0;
let loads = sample(workout);
const body: Body = {
  gender: DEFAULT_GENDER,
  view: workouts[workout]!.view,
  build: DEFAULT_BUILD,
  theme: DEFAULT_THEME,
};
let displayed: Body | undefined;
let crop: Crop = 'body';
let fill: 'blended' | 'flat' = 'blended';
let targetBy: 'group' | 'group-side' = 'group';

function options(): MapOptions {
  return {
    ...body,
    crop,
    targetBy,
    highlights: loads,
    blendMode: fill === 'blended' ? DEFAULT_BLEND_MODE : 'normal',
    colorScale: fill === 'flat' ? flatScale(body.theme) : undefined,
    hoverIntensity: 0,
  };
}

const map = new MuscleMap(byId('map'), {
  ...options(),
  width: '100%',
  height: '100%',
  tooltip: ({ label, intensity }) => label + ' · ' + intensity + '%',
  onMuscleClick: (_, __, info) => cycle(info.target),
  onReady: () => {
    displayed = { ...body };
    camera.ready();
    drawLabels();
  },
  onMapError: () => {
    if (displayed) {
      Object.assign(body, displayed);
      refresh();
    }
    message('Could not load this body. Select it again to retry.');
  },
});

const drawLabels = setupLabels(
  map,
  () => workout,
  target => intensityOf(loads, target),
  cycle,
);
const code = setupExamples(() => {
  const snippet: MapOptions = { ...options(), tooltip: true };
  if (snippet.gender === DEFAULT_GENDER) delete snippet.gender;
  if (snippet.view === DEFAULT_VIEW) delete snippet.view;
  if (snippet.theme === DEFAULT_THEME) delete snippet.theme;
  if (snippet.build === DEFAULT_BUILD) delete snippet.build;
  if (snippet.blendMode === DEFAULT_BLEND_MODE) delete snippet.blendMode;
  if (!snippet.colorScale) delete snippet.colorScale;
  if (!loads.length) delete snippet.highlights;
  return snippet;
});

const pressView = choices('view', ['front', 'back'] as const, view => {
  body.view = view;
  refresh();
});
const pressGender = choices('gender', ['male', 'female'] as const, gender => {
  body.gender = gender;
  if (!availableBuilds(gender).includes(body.build)) {
    message(`No ${gender} ${body.build} available. Showing the ${DEFAULT_BUILD}.`);
    body.build = DEFAULT_BUILD;
  }
  refresh();
});
let builds: BodyBuild[] = [];
let pressBuild: (value: BodyBuild) => void;
const pressFill = choices(
  'fill',
  ['blended', 'flat'] as const,
  value => {
    fill = value;
    refresh();
  },
  value => (value === 'blended' ? 'Blended' : 'Flat fill'),
);
const pressTarget = choices(
  'target',
  ['group', 'group-side'] as const,
  value => {
    targetBy = value;
    if (value === 'group' && loads.some(load => load.side)) {
      const merged = new Map<string, Load>();
      for (const { group, intensity } of loads) {
        if (intensity > (merged.get(group)?.intensity ?? 0)) merged.set(group, { group, intensity });
      }
      loads = [...merged.values()];
      message('Both sides now use the higher intensity.');
    }
    refresh();
  },
  value => (value === 'group' ? 'By group' : 'By side'),
);

const clear = byId<HTMLButtonElement>('clear');
const reset = byId<HTMLButtonElement>('reset');
const showWorkout = setupWorkoutPicker(chooseWorkout);

function chooseWorkout(index: number) {
  workout = (index + workouts.length) % workouts.length;
  body.view = workouts[workout]!.view;
  camera.fit();
  apply(sample(workout));
}
byId('previous').onclick = () => chooseWorkout(workout - 1);
byId('next').onclick = () => chooseWorkout(workout + 1);
reset.onclick = () => apply(sample(workout));
clear.onclick = () => apply([]);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.defaultPrevented) apply([]);
});

function apply(next: Load[]) {
  loads = next;
  refresh();
}

function cycle(target: MuscleTarget) {
  const intensity = nextLevel(intensityOf(loads, target));
  apply(setLoad(loads, target, intensity));
  byId('edited').textContent =
    title([target.side, target.group].filter(Boolean).join(' ')) + ' ' + intensity + '%';
}

function renderLoads() {
  const picks = byId('picks');
  const buttons = loads.map((load, index) => {
    const button = document.createElement('button');
    const name = title([load.side, load.group].filter(Boolean).join(' '));
    button.setAttribute('aria-label', 'Remove ' + name);
    button.append(caption(name + ' ' + load.intensity + '%'));
    button.insertAdjacentHTML(
      'beforeend',
      '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M5 19 19 5"/></svg>',
    );
    button.onclick = () => {
      apply(setLoad(loads, load, 0));
      const next = picks.querySelectorAll('button')[Math.min(index, loads.length - 1)];
      (next ?? byId('port')).focus({ preventScroll: true });
    };
    return button;
  });
  picks.replaceChildren(...buttons);
  byId('count').textContent = loads.length + (loads.length === 1 ? ' highlight' : ' highlights');
  byId('loads').hidden = !loads.length;
  clear.disabled = !loads.length;
  const original = sample(workout);
  reset.disabled =
    original.length === loads.length && original.every(item => intensityOf(loads, item) === item.intensity);
}

const themeButton = byId('theme');
function refresh() {
  document.documentElement.dataset.theme = body.theme;
  const action = body.theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme';
  themeButton.dataset.tip = action;
  themeButton.setAttribute('aria-label', action);
  showWorkout(workout);
  const available = availableBuilds(body.gender);
  if (available.join() !== builds.join()) {
    builds = available;
    pressBuild = choices('build', builds, build => {
      body.build = build;
      refresh();
    });
  }
  pressGender(body.gender);
  pressBuild(body.build);
  pressView(body.view);
  pressFill(fill);
  pressTarget(targetBy);
  map.update(options());
  renderLoads();
  drawLabels();
  code();
}
themeButton.onclick = () => {
  body.theme = body.theme === 'light' ? 'dark' : 'light';
  refresh();
};

const save = byId<HTMLButtonElement>('save');
save.onclick = async () => {
  save.disabled = true;
  try {
    const blob = await map.exportPng({ background: getComputedStyle(document.body).backgroundColor });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'muscle-map.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  } catch {
    message('Could not save the picture. Try again.');
  } finally {
    save.disabled = false;
  }
};

byId('version').textContent = 'v' + version;
byId('release').textContent = 'js-rich-body-highlighter / v' + version;
const links = Array.from(byId('links').children, link => link.cloneNode(true));
byId('footer-links').prepend(...links);

const camera = setupCamera(frame => {
  crop = frame;
  map.update({ crop });
  drawLabels();
  code();
});
refresh();
