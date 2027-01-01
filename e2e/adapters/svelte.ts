import { muscleMap, type MapOptions } from 'js-rich-body-highlighter/svelte';
import type { Adapter } from './types';

export function mount(host: HTMLElement, options: MapOptions): Adapter {
  const action = muscleMap(host.appendChild(document.createElement('div')), options);
  return { set: (next) => action.update(next), unmount: () => action.destroy() };
}
