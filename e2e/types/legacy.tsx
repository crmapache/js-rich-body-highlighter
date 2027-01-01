// Code written for 0.1 to 0.3. It is never run: `npm run typecheck` has to
// accept it without a change.
import {
  DEFAULT_BUILD, MuscleMap, availableBuilds, defaultBody, getMuscles, loadMuscles,
  type BodyView, type Highlight, type MuscleDefinition, type MuscleEventTarget, type MuscleMapOptions, type Theme,
} from 'js-rich-body-highlighter';
import { MuscleMap as ReactMap, type MuscleMapProps } from 'js-rich-body-highlighter/react';
import { MuscleMap as VueMap } from 'js-rich-body-highlighter/vue';
import { muscleMap } from 'js-rich-body-highlighter/svelte';
import { MuscleMapElement, defineMuscleMapElement } from 'js-rich-body-highlighter/web-component';

const target: MuscleEventTarget = { id: 'pectoralis', group: 'chest', name: 'Pectoralis major' };
const highlight: Highlight = { intensity: 50, ...target };
const own: MuscleDefinition = { ...target, gender: 'male', side: null, view: 'front', d: 'M0 0Z' };

const options: MuscleMapOptions = {
  highlights: [highlight],
  registry: [own],
  onMuscleEnter: (muscle: MuscleEventTarget, event?: MouseEvent) => console.log(muscle.name, event?.clientX),
  onMuscleLeave: () => {},
  onMuscleClick(muscle, event) { console.log(muscle.id, event.clientX); },
};

// Options are read back and passed on.
const view: BodyView = options.view ?? 'front';
const theme: Theme = options.theme ?? 'light';
export const masks = loadMuscles(options.gender ?? 'male', view, options.build ?? DEFAULT_BUILD);
export const url = defaultBody('male', view, theme, availableBuilds('male')[0]);
options.onMuscleClick?.(target, new MouseEvent('click'));
options.onMuscleEnter?.(target);

const map = new MuscleMap(document.body, options);
map.update({ highlights: [{ group: 'quads', intensity: 60 }], view: 'back' });
map.update();
MuscleMap.updateTogether([map], { theme });
void map.ready.then(() => map.element.querySelector('path'));
map.destroy();

const props: MuscleMapProps = { ...options, className: 'map', style: { width: 300 } };
export const tree = <ReactMap {...props} highlights={[{ id: getMuscles('male', 'front')[0]!.id, intensity: 10 }]} />;
export const vue = VueMap;
muscleMap(document.body, options).update({ ...options, view: 'back' });
defineMuscleMapElement();
const element = document.querySelector('muscle-map') as MuscleMapElement;
element.highlights = [highlight];
element.registry = undefined;
element.bodySrc = { front: '/front.webp' };
export const strongest: number = Math.max(...element.highlights.map((entry) => entry.intensity));
export const count: number = element.highlights.length;
