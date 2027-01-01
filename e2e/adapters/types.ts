import type { MapOptions } from 'js-rich-body-highlighter/lazy';

/** The same few calls for every wrapper, so one scenario can check them all. */
export interface Adapter {
  /** Replaces the full set of options, like a parent component that re-renders. */
  set(options: MapOptions): void;
  unmount(): void;
}
