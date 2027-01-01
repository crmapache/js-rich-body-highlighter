import { MuscleMap } from './MuscleMap';
import type { MapOptions } from './types';

/**
 * Keeps one map in step with a declarative parent. Wrappers hand over the full
 * set of options on every render. The engine finds out what has changed, and a
 * body that failed to load is not tried again just because the parent rendered.
 */
export class Binding {
  map: MuscleMap | null = null;
  /** Why the latest options are not on screen, if the map refused them. */
  refused: unknown;
  private turn = 0;

  /** `fail` receives options the map refused. By default they are thrown or go to `onMapError`. */
  constructor(private readonly host: HTMLElement, private readonly fail?: (error: unknown) => void) {}

  /** Options that are gone have to be present as `undefined`, which brings back the default. */
  set(next: MapOptions): void {
    const turn = ++this.turn;
    try {
      if (this.map) this.map.apply(next, false);
      else this.map = new MuscleMap(this.host, next);
    } catch (error) {
      if (turn !== this.turn) return;
      const fail = this.fail ?? next.onMapError;
      // The handler usually renders again, maybe before it returns. Take note
      // first, so the same mistake does not call it a second time.
      const repeated = String(error) === String(this.refused);
      this.refused = error;
      if (!fail) throw error;
      if (!repeated) fail(error);
      return;
    }
    // A handler may have set something newer meanwhile. Its outcome counts.
    if (turn === this.turn) this.refused = undefined;
  }

  destroy(): void {
    this.map?.destroy();
    this.map = null;
  }
}
