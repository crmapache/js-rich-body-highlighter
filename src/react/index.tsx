import { useEffect, useRef } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { Binding } from '../core/binding';
import { pickOptions } from '../core/options';
import type { MapOptions, MuscleMapOptions } from '../core/types';

interface WrapperProps {
  /** Class for the wrapper element. */
  className?: string;
  /** Inline style for the wrapper element. */
  style?: CSSProperties;
}

/** Props of a single view, as they were before 0.4.0. */
export interface MuscleMapProps extends MuscleMapOptions, WrapperProps {
  className?: string;
}

/** Props of {@link MuscleMap}. */
export type MapProps = MapOptions & WrapperProps;

// React applies className to the wrapper. Forward every other engine option,
// including undefined so removing a prop restores its default.
function toOptions(props: MapProps): MapOptions {
  const options = pickOptions(props);
  delete options.className;
  return options;
}

/**
 * Thin React wrapper around the framework-agnostic engine. It owns no render
 * logic: it creates the engine on mount, pushes prop changes through
 * `update()`, and tears the engine down on unmount. `onReady` hands over the
 * engine itself for `exportPng()` and the other methods.
 */
export function MuscleMap(props: MapProps): ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const bindingRef = useRef<Binding | null>(null);

  useEffect(() => {
    const binding = new Binding(hostRef.current!);
    bindingRef.current = binding;
    return () => {
      binding.destroy();
      bindingRef.current = null;
    };
  }, []);

  // Creates the map on the first run and syncs props on every later one. Only
  // changed options reach the engine, so running on each render is cheap.
  useEffect(() => {
    bindingRef.current?.set(toOptions(props));
  });

  return <div ref={hostRef} className={props.className} style={props.style} />;
}

export type * from '../core/public';
export { MUSCLES, MUSCLE_GROUPS, getMuscle, getMuscles } from '../data/registry';
