import { defineMuscleMapElement } from './define';

// Registers <muscle-map> on import for the common case. A tag somebody else
// took first is left alone: import from `web-component/define` to pick a name.
if (typeof customElements !== 'undefined' && !customElements.get('muscle-map')) defineMuscleMapElement();

export * from './define';
export { MUSCLES, MUSCLE_GROUPS, getMuscle, getMuscles } from '../data/registry';
