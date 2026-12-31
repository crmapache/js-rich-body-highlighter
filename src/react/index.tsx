import { useEffect, useRef } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { pickOptions } from '../core/options';
import { MuscleMap as MuscleMapCore } from '../core/MuscleMap';
import type { MuscleMapOptions } from '../core/types';

export interface MuscleMapProps extends MuscleMapOptions {
  /** Class for the wrapper element. */
  className?: string;
  /** Inline style for the wrapper element. */
  style?: CSSProperties;
}

// React applies className to the wrapper. Forward every other engine option,
// including undefined so removing a prop restores its default.
function toOptions(props: MuscleMapProps): MuscleMapOptions {
  const options = pickOptions(props as unknown as Record<string, unknown>);
  delete options.className;
  return options;
}

/**
 * Thin React wrapper around the framework-agnostic {@link MuscleMapCore}. It owns
 * no render logic: it creates the engine on mount, pushes prop changes through
 * `update()`, and tears the engine down on unmount.
 */
export function MuscleMap(props: MuscleMapProps): ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MuscleMapCore | null>(null);
  const latestProps = useRef(props);
  latestProps.current = props;

  // Create once, destroy on unmount.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const map = new MuscleMapCore(host, toOptions(latestProps.current));
    mapRef.current = map;
    return () => {
      map.destroy();
      mapRef.current = null;
    };
  }, []);

  // Sync prop changes. `update()` diffs internally, so running on every render
  // is cheap and keeps callbacks fresh without re-subscribing.
  useEffect(() => {
    mapRef.current?.update(toOptions(props));
  });

  return <div ref={hostRef} className={props.className} style={props.style} />;
}

export type { MuscleMapOptions, Highlight, BodySrc, MuscleEventTarget } from '../core/types';
export type {
  MuscleDefinition,
  MuscleGroup,
  MuscleSide,
  MuscleOffset,
  BodyBuild,
  BodyView,
  Gender,
  Theme,
} from '../data/types';
export { MUSCLES, MUSCLE_GROUPS, getMuscle, getMuscles } from '../data/registry';
