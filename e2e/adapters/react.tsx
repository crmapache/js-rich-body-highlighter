import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MuscleMap, type MapOptions } from 'js-rich-body-highlighter/react';
import type { Adapter } from './types';

export function mount(host: HTMLElement, options: MapOptions): Adapter {
  const root = createRoot(host);
  const set = (next: MapOptions) => root.render(<StrictMode><MuscleMap {...next} /></StrictMode>);
  set(options);
  return { set, unmount: () => root.unmount() };
}
