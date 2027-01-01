import { Binding } from '../core/binding';
import { pickOptions } from '../core/options';
import type { MapOptions } from '../core/types';

/**
 * Svelte action — use on any element:
 *
 * ```svelte
 * <script lang="ts">
 *   import { muscleMap } from 'js-rich-body-highlighter/svelte';
 *   let options = { gender: 'female', highlights: [{ group: 'chest', intensity: 70 }] };
 * </script>
 *
 * <div use:muscleMap={options}></div>
 * ```
 *
 * No Svelte runtime dependency — it's a plain action returning `{ update, destroy }`.
 */
export function muscleMap(
  node: HTMLElement,
  options: MapOptions = {},
): { update: (next?: MapOptions) => void; destroy: () => void } {
  const binding = new Binding(node);
  binding.set(pickOptions(options));
  return {
    update(next: MapOptions = {}) {
      binding.set(pickOptions(next));
    },
    destroy() {
      binding.destroy();
    },
  };
}

export type * from '../core/public';
export { MUSCLES, MUSCLE_GROUPS, getMuscle, getMuscles } from '../data/registry';
