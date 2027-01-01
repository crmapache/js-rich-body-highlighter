# js-rich-body-highlighter

<p align="center">
  <a href="https://js-rich-body-highlighter.vercel.app">
    <img src="https://raw.githubusercontent.com/crmapache/js-rich-body-highlighter/main/docs/hero.png" alt="Full-body muscle atlas with three shades of red and intensity labels for a sample workout" width="640" />
  </a>
</p>

<p align="center">
  <a href="https://js-rich-body-highlighter.vercel.app"><b>Try the interactive muscle atlas</b></a>
</p>

An interactive muscle map for fitness apps. **Highlight a muscle group** on a
detailed body illustration. Color blends into the grooves between muscle
bundles with `mix-blend-mode`, so the muscle looks lit from within.

In the [live demo](https://js-rich-body-highlighter.vercel.app), choose a
sample workout and tap a muscle or its label to change the intensity. Switch
between Blended and Flat fill to compare the same workout with and without
shading. Copy the code or save the current view as a PNG. The demo uses the
map's `crop` option for zooming and panning.

- A TypeScript core with zero runtime dependencies, plus React, Vue, Svelte
  and Web Component wrappers. Frameworks are optional peer dependencies.
- Male and female illustrations in three builds, front and back, with light
  and dark themes. Each body has its own masks for the same 19 muscle groups.
- Set intensity (0-100) and color by group, by mask or by side of the body, or
  let a color scale pick the color from your numbers.
- People can select muscles with a mouse, a finger or the keyboard. Your app
  gets plain objects like `{ group: 'biceps', side: 'left' }`.
- Show both views in one map, crop to a part of the body, save it as a PNG.

<p align="center">
  <img src="https://raw.githubusercontent.com/crmapache/js-rich-body-highlighter/main/docs/options.png" alt="Three maps with front and back views: a color scale for training load, different colors on the left and right side, and outlined selected muscles on a dark theme" width="820" />
</p>

## Install

```sh
npm install js-rich-body-highlighter
```

## Quick start

```ts
import { MuscleMap } from 'js-rich-body-highlighter/lazy';

const map = new MuscleMap(document.querySelector('#app')!, {
  view: 'both',
  crop: 'body',
  highlights: [
    { group: 'chest', intensity: 70 },
    { group: 'triceps', intensity: 45 },
  ],
  selection: 'multiple',
  tooltip: true,
  onSelectionChange: (selected) => console.log(selected), // [{ group: 'chest' }]
});
```

Change any option later, and remove the map together with its page:

```ts
map.update({ highlights: [{ group: 'quads', intensity: 60 }] });
map.destroy();
```

Every option below works the same way in the [framework wrappers](#frameworks).

## Body builds

`build` selects a body illustration and the masks drawn for its proportions.
Omit it to use `'mesomorph'`, the original body from 0.2.0. Muscle groups
and IDs stay the same when you change builds for a given gender and view.

<p align="center">
  <img src="https://raw.githubusercontent.com/crmapache/js-rich-body-highlighter/main/docs/builds.png" alt="Male and female ectomorphs, mesomorphs and endomorphs with the same four muscle groups highlighted" width="820" />
</p>

The exported `BodyBuild` type is `'ectomorph' | 'mesomorph' | 'endomorph'`.
Each combination includes front and back views in light and dark themes.
Use `availableBuilds(gender)` to populate a picker.

| Gender | Ectomorph | Mesomorph (default) | Endomorph |
| --- | --- | --- | --- |
| `gender: 'male'` | `build: 'ectomorph'` | `build: 'mesomorph'` | `build: 'endomorph'` |
| `gender: 'female'` | `build: 'ectomorph'` | `build: 'mesomorph'` | `build: 'endomorph'` |

```ts
import { MuscleMap, availableBuilds, type BodyBuild } from 'js-rich-body-highlighter/lazy';

const gender = 'female';
const map = new MuscleMap(document.querySelector('#map')!, {
  gender,
  highlights: [{ group: 'quads', intensity: 70 }],
});

async function selectBuild(build: BodyBuild) {
  map.update({ build });
  await map.ready;
}

for (const build of availableBuilds(gender)) {
  const button = document.createElement('button');
  button.textContent = build;
  button.onclick = () => selectBuild(build);
  document.querySelector('#picker')!.append(button);
}
```

The previous drawing and its masks stay visible until the new pair is ready.
The map keeps the hovered muscle if its ID exists on the new body. Await
`map.ready` before inspecting the SVG after mounting or switching bodies.
A failed load rejects that promise and emits a bubbling `musclemaperror`
event with the error in `event.detail.error`.

`view: 'both'` changes the two bodies in the same frame. For views in separate
places of the page, `MuscleMap.updateTogether` does the same with two maps.
Both keep their current drawings if one load fails.

```ts
MuscleMap.updateTogether([front, back], { build: 'ectomorph' });
await Promise.all([front.ready, back.ready]);
```

## Frameworks

### React

```tsx
import { MuscleMap } from 'js-rich-body-highlighter/react';

<MuscleMap
  gender="male"
  build="ectomorph"
  view="back"
  width={360}
  highlights={[{ group: 'lats', intensity: 70 }]}
  onMuscleClick={(muscle) => console.log(muscle.group)}
/>;
```

Keep the map from `onReady` in a ref to call `exportPng()` and the other methods.
In Next.js a server component can render `<MuscleMap>` as long as it passes only
data. Handlers need a client component, as with any other component.

### Vue 3

```vue
<script setup lang="ts">
import { MuscleMap } from 'js-rich-body-highlighter/vue';
</script>

<template>
  <MuscleMap gender="male" build="endomorph" view="back" :width="360"
    :highlights="[{ group: 'lats', intensity: 70 }]"
    @muscle-click="(m) => console.log(m.group)" />
</template>
```

`v-model:selected` works with `selection`.

### Svelte action

```svelte
<script lang="ts">
  import { muscleMap, type MuscleMapOptions } from 'js-rich-body-highlighter/svelte';
  const options: MuscleMapOptions = {
    gender: 'female',
    build: 'ectomorph',
    highlights: [{ group: 'chest', intensity: 70 }],
  };
</script>

<div use:muscleMap={options}></div>
```

### Web Component and Angular

Set simple values as attributes on `<muscle-map>`: `selection="multiple"`,
`target-by="group-side"`, `hover-outline="#111827"`. The options are properties too,
with the names from the table. Lists, objects and functions such as `highlights`,
`selected`, `colorScale` or `labels` are properties only. Two things differ from
the table: handlers are DOM events, and the class of the `<svg>` is
`svgClassName`.

```js
import 'js-rich-body-highlighter/web-component';

const el = document.querySelector('muscle-map');
el.highlights = [{ group: 'chest', intensity: 70 }];
el.addEventListener('muscleclick', (e) => console.log(e.detail.muscle.group));
el.addEventListener('muscleselectionchange', (e) => console.log(e.detail.selected));
```

```html
<muscle-map gender="female" build="endomorph" selection="multiple" width="360"></muscle-map>
```

The element emits `muscleenter`, `muscleleave`, `muscleclick`,
`muscleselectionchange`, `muscleready` and `musclemaperror`. Add the `interactive`
attribute when you only listen for `muscleclick`: an element cannot see its
listeners, and this tells it to take the keyboard as well. `el.instance` is the
map with its methods.

If another library already uses the `muscle-map` tag, import
`defineMuscleMapElement` from `js-rich-body-highlighter/web-component/define` and
call it with your own tag name.

In **Angular**, import the element once and add `CUSTOM_ELEMENTS_SCHEMA` to your
component or module. Use `<muscle-map>` in your template with `[attr.build]`,
`[highlights]` and `(muscleclick)`.

## Highlighting

Target a **group** or a single mask **id**. Each highlight has an
`intensity` of 0-100 and an optional `color`.

```ts
map.update({
  highlights: [
    { group: 'chest', intensity: 70 },                    // both pecs, red (the default)
    { group: 'biceps', intensity: 50, color: '#22c55e' }, // green
    { id: 'rectus_abdominis_female', intensity: 30 },     // one specific mask
  ],
});
```

Each group selects every matching mask in the current view, for any gender
and build. When several entries hit the same muscle, the highest intensity wins.

### Left and right

Add `side` to color one half. Sides belong to the person on the picture, so
the left shoulder stays the left one when the body turns around.

```ts
map.update({
  highlights: [
    { group: 'shoulders', intensity: 80 },
    { group: 'shoulders', side: 'left', intensity: 20, color: '#2563eb' },
  ],
});
```

An entry with a side replaces the general one for that side, even when its
intensity is lower or zero.

### Muscle groups

`neck`, `chest`, `shoulders`, `biceps`, `triceps`, `forearms`, `abs`, `obliques`,
`serratus`, `upper_back`, `lats`, `lower_back`, `glutes`, `hip_flexors`, `quads`,
`adductors`, `hamstrings`, `calves`, `tibialis`.

A group lights up on every view where the muscle is visible. `lats` and `triceps`
also show on the front, `obliques` and `quads` also show on the back.

Exported as `MUSCLE_GROUPS` (in head-to-toe order) for building legends, pickers,
or presets.

### Color scale

By default the color is the same and `intensity` sets how strong the paint is.
With `colorScale` the intensity picks the color, and every muscle above 0 is
painted at full strength. Low values stay visible that way.

```ts
new MuscleMap(container, {
  colorScale: ['#ffe08a', '#f8961e', '#d00000'], // 0, 50, 100
  highlights: [
    { group: 'quads', intensity: 100 },
    { group: 'calves', intensity: 20 },
  ],
  // A hover tint would hide the color that carries the data.
  hoverIntensity: 0,
  hoverOutline: '#111827',
});
```

Use colors with alpha for a softer look. `createColorScale` makes the same
scale for a legend, or one in the units of your data:

```ts
import { createColorScale } from 'js-rich-body-highlighter/lazy';

const bySets = createColorScale([[0, '#ffe08a'], [6, '#f8961e'], [12, '#d00000']]);
bySets(9); // '#e44b0f', the same in Node and in the browser

const load = { quads: 12, calves: 5 };
const highlights = Object.entries(load)
  .map(([group, sets]) => ({ group, intensity: 90, color: bySets(sets) }));
```

Pass `'step'` as the second argument to switch colors at each stop instead of
blending them. `colorScale` also takes a function of the intensity.

### Outlines and hover

`outline`, `hoverOutline` and `selectedOutline` are colors, `outlineWidth` is in
CSS pixels at any size of the map. A highlight can have its own `outline`, and
`'none'` removes an inherited one. Tune the hover tint with `hoverHighlight`,
`hoverIntensity` and `hoverColor`.

A muscle that is already highlighted at `hoverIntensity` (35) or more does not
change on hover. Set `hoverColor` or `hoverOutline` if your maps are bright.

`transitionDuration` fades all of these changes. It is off by default, and
ignored when the system asks for reduced motion.

## Selection

```tsx
import { useState } from 'react';
import { MuscleMap, type MuscleTarget } from 'js-rich-body-highlighter/react';

export function MusclePicker() {
  const [selected, setSelected] = useState<readonly MuscleTarget[]>([]);
  return (
    <MuscleMap
      selection="multiple"
      selected={selected}
      onSelectionChange={(next) => next.length <= 3 && setSelected(next)}
      disabledTargets={[{ group: 'neck' }]}
    />
  );
}
```

`selection` is `'single'` or `'multiple'`. Pass `selected` to own the value, or
leave it out and let the map keep track, starting from `defaultSelected`. The
selection is an array of plain objects that you can store as JSON.

`targetBy` sets what a click picks:

| `targetBy` | Clicking the left rear deltoid gives | Kept when you change |
| --- | --- | --- |
| `'group'` (default with `selection`) | `{ group: 'shoulders' }` | view, gender, build |
| `'group-side'` | `{ group: 'shoulders', side: 'left' }` | view, gender, build |
| `'id'` | `{ id: 'deltoids_back' }` | build |
| `'id-side'` | `{ id: 'deltoids_back', side: 'left' }` | build |

Hovering, tooltips and the keyboard work on the same unit. Without `selection`
the default is `'id'`. Muscles that the current view does not show stay
selected and come back with their view.

Selected muscles get a blue outline, so their color still shows the data. Change
it with `selectedOutline`, or repaint them with `selectedColor` and
`selectedIntensity`.

## Tooltips, names and the keyboard

`tooltip: true` shows the name of a muscle on hover, on keyboard focus and on
tap. Return your own text from a function:

```ts
new MuscleMap(container, {
  tooltip: ({ label, intensity }) => (intensity ? `${label}: ${intensity}%` : label),
  labels: {
    groups: { chest: 'Pecho', biceps: 'Bíceps' },
    sides: { left: 'izquierdo', right: 'derecho' },
  },
});
```

`labels` translates groups, single masks (`ids`) and sides. `labels.format`
builds the whole label when a comma between the muscle and the side does not fit
your language. Style the tooltip with the CSS variables `--mm-tooltip-background`,
`-color`, `-font`, `-padding`, `-radius`, `-border`, `-shadow` and `-max-width`.

A map with `selection`, `tooltip` or `onMuscleClick` is one tab stop. Arrow keys
move between muscles from head to toe, Home and End jump to the ends, Enter and
Space click. Muscles are buttons with names, and with a pressed state when they
can be selected. Any other map is a single image for a screen reader. Describe it
with `ariaLabel`, for example "Muscles trained this week: chest, triceps".
`interactive: false` turns any map into a picture.

## Crop

```ts
map.update({ crop: 'body' });                              // without the empty margins
map.update({ crop: 'upper' });                             // or 'lower'
map.update({ crop: [{ group: 'biceps', side: 'left' }] }); // one muscle up close
map.update({ crop: { x: 90, y: 60, width: 180, height: 160 } }); // in the units of the masks
```

The margins take up 27-38% of the width, so `'body'` makes the figure larger in
the same space. Muscles outside the frame cannot be clicked or focused.

## Save as an image

```ts
const png = await map.exportPng({ width: 1080, background: '#ffffff' });
const file = new File([png], 'workout.png', { type: 'image/png' });
```

The picture shows the map as it is at the moment of the call, or as soon as a body
that is still loading arrives. Hover, focus and the tooltip are left out. The
background is transparent unless you set one, and `includeSelection: false`
leaves the selection out. This runs in the browser.

If `bodySrc` points to another site, that site has to send CORS headers. Keep a
`blob:` URL alive until the promise settles, because the image is read again.

## Events

```ts
map.update({
  onMuscleClick: (muscle, event, info) => {
    console.log(muscle); // { id: 'deltoids', group: 'shoulders', name: 'Deltoids' }
    console.log(info);   // { target, view, side, intensity, selected, label, ...muscle }
  },
});
```

`onMuscleEnter` and `onMuscleLeave` get the same arguments. They also fire for
keyboard focus, then `event` is `undefined`. `onSelectionChange(selected, change)`
comes after the click.

`onReady(map)` fires each time a body is on screen with its masks, and hands you
the map inside any wrapper. `onMapError(error)` fires when a body fails to load,
and the previous one stays visible.

## Methods

- `update(options)` merges options. `undefined` brings back a default.
- `getSelection()` and `clearSelection()`.
- `getTargets()` lists the muscles on screen with their labels, selected and
  disabled state, and the element to focus. Use it to build a list next to the map.
- `exportPng(options)`, `ready`, `element`, `destroy()`.
- `MuscleMap.updateTogether(maps, options)` switches separate maps in one frame.

## CSS hooks

Every muscle path has `data-muscle-id`, `data-muscle-group`, `data-view`,
`data-side` and `data-state`. The state is a list of `highlighted`, `hovered`,
`focused`, `selected` and `disabled`.

```css
.map [data-muscle-group='chest'][data-state~='highlighted'] {
  animation: pulse 1.2s infinite alternate;
}
@keyframes pulse { to { opacity: 0.3; } }
```

## Options

| Option | Type | Default | Notes |
| --- | --- | --- | --- |
| **Body** | | | |
| `gender` | `'male' \| 'female'` | `'male'` | picks body + mask set |
| `build` | `BodyBuild` | `'mesomorph'` | selects matching image and masks |
| `view` | `'front' \| 'back' \| 'both'` | `'front'` | `'both'` shows them side by side |
| `theme` | `'light' \| 'dark' \| 'auto'` | `'light'` | swaps body image only, `'auto'` follows the system |
| `crop` | `'none' \| 'body' \| 'upper' \| 'lower' \| MuscleTarget[] \| Rect` | `'none'` | part of the body to show |
| `width`, `height` | `number \| string` | `'100%'`, `'auto'` | px number or CSS string |
| `bodySrc` | `string \| { front?, back? }` | bundled image | bring your own image(s) |
| `registry` | `MuscleDefinition[]` | built-in | custom muscle set |
| **Color** | | | |
| `highlights` | `{ id?, group?, side?, intensity, color?, outline? }[]` | `[]` | `intensity` 0-100 |
| `color` | `string` | `'#ff0000'` | global highlight color |
| `colorScale` | `string[] \| (intensity) => string` | none | color by intensity |
| `blendMode` | `string` | `'multiply'` | any CSS `mix-blend-mode` |
| `hoverHighlight` | `boolean` | `true` | highlight on hover |
| `hoverIntensity` | `number` | `35` | 0-100 |
| `hoverColor` | `string` | muscle color | distinct tint for the hovered muscle |
| `selectedColor` | `string` | muscle color | |
| `selectedIntensity` | `number` | unchanged | 100 when only `selectedColor` is set |
| `outline` | `string` | none | outline of every muscle |
| `hoverOutline` | `string` | none | |
| `selectedOutline` | `string` | `'#2563eb'` | `'none'` removes it |
| `outlineWidth` | `number` | `2` | CSS px |
| `transitionDuration` | `number` | `0` | ms |
| **Input** | | | |
| `selection` | `'none' \| 'single' \| 'multiple'` | `'none'` | |
| `selected` | `MuscleTarget[]` | none | set it to own the selection |
| `defaultSelected` | `MuscleTarget[]` | `[]` | until the first click |
| `targetBy` | `'id' \| 'id-side' \| 'group' \| 'group-side'` | see [Selection](#selection) | |
| `disabledTargets` | `MuscleTarget[]` | `[]` | keep their color, take no input |
| `interactive` | `boolean` | `true` | `false` makes a picture |
| **Text** | | | |
| `tooltip` | `boolean \| (info) => string` | `false` | |
| `labels` | `{ groups?, ids?, sides?, format? }` | English | |
| `ariaLabel` | `string` | `'Muscle map, front'` | name of the whole map |
| `className` | `string` | none | class of the `<svg>`, in React of the wrapper |
| **Handlers** | | | |
| `onMuscleEnter`, `onMuscleLeave`, `onMuscleClick` | `(muscle, event, info) => void` | none | see [Events](#events) |
| `onSelectionChange` | `(selected, change) => void` | none | |
| `onReady` | `(map) => void` | none | |
| `onMapError` | `(error) => void` | none | |

In TypeScript the full set is `MapOptions`. `MuscleMapOptions` is the same
without `'both'`, `'auto'` and the third handler argument, as it was in 0.3.

## How it works

- The body is a raster image inside an `<svg>`. Each muscle is a `<path>` traced
  over it, filled with the highlight color and blended with
  `mix-blend-mode: multiply`. Intensity is the path's opacity (0-100 → 0-1).
- The `<svg>` is `isolation: isolate`, so the blend only affects the body image,
  not the page behind it. Outlines are drawn above the blend.
- Image and masks share one coordinate system (361.16 × 541.87, the 1365×2048
  body at 96 DPI), so sizing the `<svg>` scales everything together.

## Custom bodies and masks

`bodySrc` overrides the image URL for every build. Pass a string for a
single view or an object with `front` and/or `back`. An omitted view uses
the bundled image. If you change the artwork's shape, supply matching paths
in `registry` using the same SVG coordinates as the bundled bodies.

```ts
import { MuscleMap, loadMuscles, type BodyBuild } from 'js-rich-body-highlighter/lazy';

const build: BodyBuild = 'mesomorph';
const masks = await loadMuscles('female', 'front', build);
const map = new MuscleMap(document.querySelector('#app')!, {
  gender: 'female',
  build,
  bodySrc: { front: '/my-recolored-front.webp' },
  registry: masks.map(mask => ({ ...mask, build })),
});
```

Masks you draw yourself count as one piece until you give them a side: set
`side: 'left'` on a one-sided mask, or keep `side: null` and add
`sidePaths: { left, right }` to a pair. Bundled masks copied with
`{ ...mask }` keep their sides. Masks that went through JSON, or got a new
outline, need `sidePaths`.

A custom `MuscleDefinition[]` replaces the built-in registry. Include masks
for every view you intend to show. The map filters by gender and view,
then looks for a matching `build`. A mask without a `build` applies to all
builds unless a build-specific mask has the same ID.

- `defaultBody(gender, view, theme, build?)` returns the WebP URL. An
  unavailable combination throws a `RangeError`. The legacy `DEFAULT_BODIES`
  object contains only the eight original mesomorph URLs, keyed by
  `gender-view-theme`.
- `await loadMuscles(gender, view, build?)` loads one set of bundled masks.
- `MUSCLES`, `getMuscle(id)` and `getMuscles(gender, view)` remain synchronous
  for the original bodies. `getMuscles(gender, view, registry, build?)`
  filters a custom array synchronously.

## Bundle and images

The package ships WebP images as separate files referenced via
`new URL(..., import.meta.url)`. A map requests one WebP and loads one mask
module for each view it shows. Changing only the theme reuses the masks. The
browser caches imported modules.

For direct ESM imports, use `js-rich-body-highlighter/lazy` to skip the
synchronous 0.2.0 registry. The main entry also exports that registry for
backward compatibility. Bundlers with tree shaking can remove it when unused.

## Upgrading from 0.3

Your code keeps working, and the map looks the same until you use a new option.
A few things behave differently:

- A map with `onMuscleClick` is now a tab stop, and Enter or Space call the
  handler.
- Screen readers announce the map, as "Muscle map, front" until you set `ariaLabel`.
- `<muscle-map hover-highlight="false">` no longer shows a pointer cursor. Add
  `interactive` if you listen for `muscleclick`, which also enables the keyboard.
- After a failed load, a map tries again when you call `update()` without arguments
  or with any option of the body. A change of colors does not retry, and in a
  framework neither does another render with the same body.
- Images sit inside a `<g class="mm-view">`, in case your CSS selects `svg > image`.

## License

[MIT](./LICENSE)
