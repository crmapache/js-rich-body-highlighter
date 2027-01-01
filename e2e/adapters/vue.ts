import { createApp, h, shallowRef } from 'vue';
import { MuscleMap, type MapOptions } from 'js-rich-body-highlighter/vue';
import type { Adapter } from './types';

export function mount(host: HTMLElement, options: MapOptions): Adapter {
  const current = shallowRef(options);
  const app = createApp({ render: () => h(MuscleMap, current.value) });
  app.mount(host);
  return { set: (next) => { current.value = next; }, unmount: () => app.unmount() };
}

/** What `v-model:selected` compiles to. */
export function mountModel(host: HTMLElement, options: MapOptions): { value: () => unknown } {
  const selected = shallowRef(options.selected);
  createApp({
    render: () => h(MuscleMap, {
      ...options, selected: selected.value, 'onUpdate:selected': (next) => { selected.value = next; },
    }),
  }).mount(host);
  return { value: () => selected.value };
}
