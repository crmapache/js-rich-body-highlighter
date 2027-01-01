import 'js-rich-body-highlighter/web-component';
import type { MapOptions, MuscleMapElement } from 'js-rich-body-highlighter/web-component';
import type { Adapter } from './types';

export function mount(host: HTMLElement, options: MapOptions): Adapter {
  const element = document.createElement('muscle-map') as MuscleMapElement;
  let current: MapOptions = {};
  element.addEventListener('muscleclick', ({ detail }) =>
    current.onMuscleClick?.(detail.muscle, detail.originalEvent as MouseEvent, detail.info));
  element.addEventListener('muscleselectionchange', ({ detail }) => current.onSelectionChange?.(detail.selected, detail.change));
  element.addEventListener('muscleready', ({ detail }) => current.onReady?.(detail.map));
  element.addEventListener('musclemaperror', ({ detail }) => current.onMapError?.(detail.error));
  const set = (next: MapOptions) => {
    const properties = Object.fromEntries(Object.entries({ ...current, ...next })
      .filter(([key]) => !key.startsWith('on')).map(([key]) => [key, next[key as keyof MapOptions]]));
    current = next;
    Object.assign(element, properties);
  };
  set(options);
  host.append(element);
  return { set, unmount: () => element.remove() };
}
