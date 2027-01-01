import { Binding } from '../core/binding';
import type { MuscleMap } from '../core/MuscleMap';
import { passive } from '../core/options';
import type { Highlight, MapOptions, MuscleEventTarget, MuscleInfo, MuscleTarget, SelectionChange } from '../core/types';

type Handler = 'onMuscleEnter' | 'onMuscleLeave' | 'onMuscleClick' | 'onSelectionChange' | 'onReady' | 'onMapError';
/** `ariaLabel` and `className` already mean something on every element. */
type Property = Exclude<keyof MapOptions, Handler | 'ariaLabel' | 'className'>;

const text = (value: string) => value || undefined;
const flag = (value: string) => value !== 'false';
/** `300` -> 300 (px), `50%`/`20rem` -> kept as a CSS string. */
const dimension = (value: string) => (/^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value);

const ATTRIBUTES: Record<string, [key: keyof MapOptions, read: (value: string) => unknown]> = {
  view: ['view', text],
  gender: ['gender', text],
  build: ['build', text],
  theme: ['theme', text],
  crop: ['crop', text],
  color: ['color', text],
  'blend-mode': ['blendMode', text],
  width: ['width', dimension],
  height: ['height', dimension],
  'hover-highlight': ['hoverHighlight', flag],
  'hover-intensity': ['hoverIntensity', Number],
  'hover-color': ['hoverColor', text],
  'selected-color': ['selectedColor', text],
  'selected-intensity': ['selectedIntensity', Number],
  outline: ['outline', text],
  'hover-outline': ['hoverOutline', text],
  'selected-outline': ['selectedOutline', text],
  'outline-width': ['outlineWidth', Number],
  'transition-duration': ['transitionDuration', Number],
  'target-by': ['targetBy', text],
  selection: ['selection', text],
  interactive: ['interactive', flag],
  tooltip: ['tooltip', flag],
  'aria-label': ['ariaLabel', text],
};

// Exhaustive on purpose: a new option has to decide how the element takes it.
const PROPERTIES = Object.keys({
  view: 1, gender: 1, build: 1, theme: 1, crop: 1, highlights: 1, width: 1, height: 1, color: 1, colorScale: 1,
  blendMode: 1, hoverHighlight: 1, hoverIntensity: 1, hoverColor: 1, selectedColor: 1, selectedIntensity: 1,
  outline: 1, hoverOutline: 1, selectedOutline: 1, outlineWidth: 1, transitionDuration: 1, targetBy: 1,
  selection: 1, selected: 1, defaultSelected: 1, disabledTargets: 1, interactive: 1, labels: 1, tooltip: 1,
  bodySrc: 1, registry: 1,
} satisfies Record<Property, 1>) as Property[];

/** Applied at once, as they were before 0.4.0. The rest waits for the end of the task. */
const IMMEDIATE: readonly string[] = ['highlights', 'registry', 'bodySrc'];

const ATTRIBUTE_OF = new Map(Object.entries(ATTRIBUTES).map(([name, [key]]) => [key, name]));

interface MuscleDetail {
  muscle: MuscleEventTarget;
  originalEvent?: Event;
  info: MuscleInfo;
}

export interface MuscleMapElementEventMap extends HTMLElementEventMap {
  muscleenter: CustomEvent<MuscleDetail>;
  muscleleave: CustomEvent<MuscleDetail>;
  muscleclick: CustomEvent<MuscleDetail>;
  muscleselectionchange: CustomEvent<{ selected: readonly MuscleTarget[]; change: SelectionChange }>;
  muscleready: CustomEvent<{ map: MuscleMap }>;
  musclemaperror: CustomEvent<{ error: unknown }>;
}

// On a server there is no HTMLElement, and importing the package must not throw.
const Base = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/**
 * `<muscle-map>` custom element — the universal wrapper. Works in plain HTML and
 * in any framework (Angular, Solid, Qwik, Astro, …). Simple values are attributes
 * (`gender`, `view`, `theme`, `color`, `hover-color`, `width`, …), and every option
 * is also a property. A property wins over its attribute until set to `undefined`.
 *
 * Hover/click are emitted as DOM `CustomEvent`s (`muscleenter` / `muscleleave` /
 * `muscleclick`) whose `detail` is `{ muscle, originalEvent, info }`. Listening
 * is invisible to an element: set `interactive` so `muscleclick` also works from
 * the keyboard.
 */
export class MuscleMapElement extends Base {
  /** Recognizes the element across copies of the package. */
  static readonly isMuscleMap = true;

  static get observedAttributes(): string[] {
    return Object.keys(ATTRIBUTES);
  }

  static {
    for (const key of PROPERTIES) {
      Object.defineProperty(this.prototype, key, {
        configurable: true,
        enumerable: true,
        get(this: MuscleMapElement) { return this.readOption(key); },
        set(this: MuscleMapElement, value: unknown) { this.writeOption(key, value); },
      });
    }
  }

  private binding: Binding | null = null;
  private queued = false;
  private svgClass?: string;
  private readonly values: Partial<Record<Property, unknown>> = { highlights: [] };

  connectedCallback(): void {
    if (this.binding) return;
    if (!this.style.display) this.style.display = 'block';
    // Values assigned before the element was defined hide the accessors above.
    for (const key of [...PROPERTIES, 'svgClassName'] as const) {
      if (!Object.prototype.hasOwnProperty.call(this, key)) continue;
      const value = (this as Record<string, unknown>)[key];
      delete (this as Record<string, unknown>)[key];
      (this as Record<string, unknown>)[key] = value;
    }
    this.binding = new Binding(this, (error) => {
      console.error(error);
      this.emit('musclemaperror', { error }, true);
    });
    this.sync();
  }

  disconnectedCallback(): void {
    this.binding?.destroy();
    this.binding = null;
  }

  attributeChangedCallback(): void {
    this.schedule();
  }

  /** Resolves when the latest attributes and properties are on screen. */
  get ready(): Promise<void> {
    return Promise.resolve().then(() => {
      if (this.binding?.refused) throw this.binding.refused;
      return this.binding?.map?.ready;
    });
  }

  /** The engine behind the element, for `exportPng()` and the other methods. Null while detached. */
  get instance(): MuscleMap | null {
    return this.binding?.map ?? null;
  }

  /** Class of the inner `<svg>`. `className` is the element's own. */
  get svgClassName(): string | undefined {
    return this.svgClass;
  }
  set svgClassName(value: string | undefined) {
    this.svgClass = value;
    this.schedule();
  }

  private readOption(key: Property): unknown {
    const value = this.values[key];
    if (value !== undefined) return value;
    const name = ATTRIBUTE_OF.get(key);
    const attribute = name ? this.getAttribute(name) : null;
    return attribute === null ? undefined : ATTRIBUTES[name!]![1](attribute);
  }

  private writeOption(key: Property, value: unknown): void {
    this.values[key] = value ?? (key === 'highlights' ? [] : undefined);
    if (this.binding?.map && !this.queued && IMMEDIATE.includes(key)) this.sync();
    else this.schedule();
  }

  private schedule(): void {
    // A framework may set gender and build in separate DOM calls. Resolve the
    // pair once, without starting a request for an intermediate selection.
    if (!this.binding || this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      if (this.queued) this.sync();
    });
  }

  private sync(): void {
    this.queued = false;
    if (!this.binding) return;
    const options: Record<string, unknown> = {
      ariaLabel: this.getAttribute('aria-label') || undefined,
      className: this.svgClass,
      onMuscleEnter: this.onEnter,
      onMuscleLeave: this.onLeave,
      // Only an explicit `interactive` says that somebody waits for the click.
      onMuscleClick: this.readOption('interactive') === true ? this.onAction : this.onClick,
      onSelectionChange: this.onSelection,
      onReady: this.onMapReady,
    };
    for (const key of PROPERTIES) options[key] = this.readOption(key);
    this.binding.set(options as MapOptions);
  }

  private readonly onEnter = this.forward('muscleenter');
  private readonly onLeave = this.forward('muscleleave');
  private readonly onClick = this.forward('muscleclick');
  private readonly onAction = (muscle: MuscleEventTarget, event: MouseEvent, info: MuscleInfo): void =>
    this.onClick(muscle, event, info);
  private readonly onSelection = (selected: readonly MuscleTarget[], change: SelectionChange): void =>
    this.emit('muscleselectionchange', { selected, change }, true);
  private readonly onMapReady = (map: MuscleMap): void => this.emit('muscleready', { map }, true);

  private forward(type: string) {
    const handler = (muscle: MuscleEventTarget, originalEvent: MouseEvent | undefined, info: MuscleInfo): void => {
      this.emit(type, { muscle, originalEvent, info });
      // A listener may have just blocked the muscle. Do not wait for the end of the task.
      if (this.queued) this.sync();
    };
    passive.add(handler);
    return handler;
  }

  private emit(type: string, detail: object, composed = false): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed }));
  }
}

/** Anything can be set back to `undefined`. Lists of highlights are always there, as in 0.3. */
type Properties = { [K in Exclude<Property, 'highlights'>]-?: MapOptions[K] | undefined } & { highlights: Highlight[] };

export interface MuscleMapElement extends Properties {
  addEventListener<K extends keyof MuscleMapElementEventMap>(
    type: K,
    listener: (this: MuscleMapElement, event: MuscleMapElementEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void;
  removeEventListener<K extends keyof MuscleMapElementEventMap>(
    type: K,
    listener: (this: MuscleMapElement, event: MuscleMapElementEventMap[K]) => void,
    options?: boolean | EventListenerOptions,
  ): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions): void;
}

/**
 * Register the element. Safe to call again with the same tag, and with another
 * one when something else on the page already uses `muscle-map`.
 */
export function defineMuscleMapElement(tag = 'muscle-map'): void {
  if (typeof customElements === 'undefined') return;
  const taken = customElements.get(tag) as (CustomElementConstructor & { isMuscleMap?: boolean }) | undefined;
  if (taken?.isMuscleMap) return;
  if (taken) throw new Error(`[MuscleMap] <${tag}> is already defined by something else. Pass another tag`);
  try {
    customElements.define(tag, MuscleMapElement);
  } catch (error) {
    // A constructor can back one tag only. Further tags get a subclass.
    if ((error as DOMException).name !== 'NotSupportedError') throw error;
    customElements.define(tag, class extends MuscleMapElement {});
  }
}

export type * from '../core/public';
