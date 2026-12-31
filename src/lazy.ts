export { MuscleMap } from './core/MuscleMap';
export type { MuscleMapOptions, Highlight, BodySrc, MuscleEventTarget } from './core/types';

export {
  PX2MM,
  VIEWBOX_WIDTH,
  VIEWBOX_HEIGHT,
  DEFAULT_COLOR,
  DEFAULT_BLEND_MODE,
  DEFAULT_VIEW,
  DEFAULT_GENDER,
  DEFAULT_THEME,
  DEFAULT_BUILD,
} from './core/constants';

export { MUSCLE_GROUPS } from './data/groups';
export { loadMuscles } from './data/load';
export type {
  MuscleDefinition,
  MuscleGroup,
  MuscleSide,
  MuscleOffset,
  BodyBuild,
  BodyView,
  Gender,
  Theme,
} from './data/types';

export { availableBuilds, defaultBody, DEFAULT_BODIES } from './assets';
