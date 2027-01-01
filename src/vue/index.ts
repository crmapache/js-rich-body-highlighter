import { defineComponent, h, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { PropType, Ref } from 'vue';
import { Binding } from '../core/binding';
import { pickOptions } from '../core/options';
import type { MapOptions, MuscleTarget } from '../core/types';

/** An optional prop. Without `default`, Vue turns a missing boolean into `false`. */
const prop = <K extends keyof MapOptions>(type: unknown) =>
  ({ type: type as PropType<NonNullable<MapOptions[K]>>, default: undefined });

/**
 * Thin Vue 3 wrapper around the framework-agnostic engine. Props mirror
 * {@link MapOptions}; it owns no render logic, just creating, updating and
 * destroying the engine across the component lifecycle. Supports
 * `v-model:selected`.
 */
export const MuscleMap = defineComponent({
  name: 'MuscleMap',
  props: {
    view: prop<'view'>(String),
    gender: prop<'gender'>(String),
    build: prop<'build'>(String),
    theme: prop<'theme'>(String),
    crop: prop<'crop'>([String, Object, Array]),
    highlights: prop<'highlights'>(Array),
    width: prop<'width'>([Number, String]),
    height: prop<'height'>([Number, String]),
    color: prop<'color'>(String),
    colorScale: prop<'colorScale'>([Array, Function]),
    blendMode: prop<'blendMode'>(String),
    hoverHighlight: prop<'hoverHighlight'>(Boolean),
    hoverIntensity: prop<'hoverIntensity'>(Number),
    hoverColor: prop<'hoverColor'>(String),
    selectedColor: prop<'selectedColor'>(String),
    selectedIntensity: prop<'selectedIntensity'>(Number),
    outline: prop<'outline'>(String),
    hoverOutline: prop<'hoverOutline'>(String),
    selectedOutline: prop<'selectedOutline'>(String),
    outlineWidth: prop<'outlineWidth'>(Number),
    transitionDuration: prop<'transitionDuration'>(Number),
    targetBy: prop<'targetBy'>(String),
    selection: prop<'selection'>(String),
    selected: prop<'selected'>(Array),
    defaultSelected: prop<'defaultSelected'>(Array),
    disabledTargets: prop<'disabledTargets'>(Array),
    interactive: prop<'interactive'>(Boolean),
    labels: prop<'labels'>(Object),
    tooltip: prop<'tooltip'>([Boolean, Function]),
    ariaLabel: prop<'ariaLabel'>(String),
    bodySrc: prop<'bodySrc'>([String, Object]),
    registry: prop<'registry'>(Array),
    className: prop<'className'>(String),
    onMuscleEnter: prop<'onMuscleEnter'>(Function),
    onMuscleLeave: prop<'onMuscleLeave'>(Function),
    onMuscleClick: prop<'onMuscleClick'>(Function),
    onSelectionChange: prop<'onSelectionChange'>(Function),
    onReady: prop<'onReady'>(Function),
    onMapError: prop<'onMapError'>(Function),
  } satisfies Record<keyof MapOptions, unknown>,
  emits: {
    'update:selected': (selected: readonly MuscleTarget[]) => Array.isArray(selected),
  },
  setup(props, { emit }) {
    const host: Ref<HTMLDivElement | null> = ref(null);
    let binding: Binding | null = null;
    const onSelectionChange: MapOptions['onSelectionChange'] = (selected, change) => {
      emit('update:selected', selected);
      props.onSelectionChange?.(selected, change);
    };
    const toOptions = (): MapOptions => ({ ...pickOptions(props), onSelectionChange });

    onMounted(() => {
      binding = new Binding(host.value!);
      binding.set(toOptions());
    });
    watch(
      () => ({ ...props }),
      () => binding?.set(toOptions()),
      { deep: true },
    );
    onBeforeUnmount(() => {
      binding?.destroy();
      binding = null;
    });

    return () => h('div', { ref: host, class: props.className });
  },
});

export default MuscleMap;
export type * from '../core/public';
export { MUSCLES, MUSCLE_GROUPS, getMuscle, getMuscles } from '../data/registry';
