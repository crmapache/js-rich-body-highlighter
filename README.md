# js-rich-body-highlighter

<p align="center">
  <a href="https://js-rich-body-highlighter.vercel.app">
    <img src="https://raw.githubusercontent.com/crmapache/js-rich-body-highlighter/main/docs/hero.png" alt="Front and back muscle maps with highlighted muscle groups" width="640" />
  </a>
</p>

<p align="center">
  <a href="https://js-rich-body-highlighter.vercel.app"><b>Live demo →</b></a>
</p>

An interactive muscle map for fitness apps. **Highlight a muscle group** on a
detailed body illustration. Color blends into the grooves between muscle
bundles with `mix-blend-mode`, so the muscle looks lit from within.

- A TypeScript core with zero runtime dependencies, plus React, Vue, Svelte
  and Web Component wrappers. Frameworks are optional peer dependencies.
- Male and female illustrations in front and back views, with light and
  dark themes. Each body has its own masks for the same 19 muscle groups.
- Set intensity (0–100) and color by group or mask ID. Listen for hover and
  click events, or use the built-in hover highlight.
- Set the width once. The image and paths scale together in one SVG.

## Install

```sh
npm install js-rich-body-highlighter
```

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

When showing two views side by side, use `MuscleMap.updateTogether` to change
their bodies in the same frame. Both keep their current drawings if one load
fails. Here `front` and `back` are already mounted maps.

```ts
MuscleMap.updateTogether([front, back], { build: 'ectomorph' });
await Promise.all([front.ready, back.ready]);
```

## Usage

### Core (any framework / vanilla)

```ts
import { MuscleMap } from 'js-rich-body-highlighter';

const map = new MuscleMap(document.querySelector('#app')!, {
  gender: 'female',
  build: 'endomorph',
  view: 'front',
  width: 360,
  highlights: [
    { group: 'chest', intensity: 70 },
    { group: 'abs', intensity: 45, color: '#22c55e' },
  ],
  onMuscleClick: (muscle) => console.log(muscle.group), // 'chest', 'abs', …
});

map.update({ highlights: [{ group: 'quads', intensity: 60 }] });
await map.ready;
// When the view is removed, call map.destroy().
```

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

Set `build` and other simple values as attributes on `<muscle-map>`.
Set `highlights`, `registry` and `bodySrc` as properties. The element emits
`muscleenter`, `muscleleave` and `muscleclick` DOM events.

```js
import 'js-rich-body-highlighter/web-component';

const el = document.querySelector('muscle-map');
el.highlights = [{ group: 'chest', intensity: 70 }];
el.addEventListener('muscleclick', (e) => console.log(e.detail.muscle.group));
```

```html
<muscle-map gender="female" build="endomorph" view="front" width="360"></muscle-map>
```

In **Angular**, import the element once and add `CUSTOM_ELEMENTS_SCHEMA` to your
component or module. Use `<muscle-map>` in your template with `[attr.build]`,
`[highlights]` and `(muscleclick)`.

## Highlighting

Target a **group** or a single mask **id**. Each highlight has an
`intensity` of 0–100 and an optional `color`.

```ts
highlights: [
  { group: 'chest', intensity: 70 },              // both pecs, red (the default)
  { group: 'biceps', intensity: 50, color: '#22c55e' }, // green
  { id: 'rectus_abdominis_female', intensity: 30 }, // one specific mask
];
```

Each group selects every matching mask in the current view, for any gender
and build. Customize hover feedback with `hoverHighlight`, `hoverIntensity`
and `hoverColor`.

### Muscle groups

`neck`, `chest`, `shoulders`, `biceps`, `triceps`, `forearms`, `abs`, `obliques`,
`serratus`, `upper_back`, `lats`, `lower_back`, `glutes`, `hip_flexors`, `quads`,
`adductors`, `hamstrings`, `calves`, `tibialis`.

A group lights up on every view where the muscle is visible. `lats` and `triceps`
also show on the front, `obliques` and `quads` also show on the back.

Exported as `MUSCLE_GROUPS` (in head-to-toe order) for building legends, pickers,
or presets.

## Options

| Option                                          | Type                                          | Default       | Notes |
| ----------------------------------------------- | --------------------------------------------- | ------------- | ----- |
| `gender`                                        | `'male' \| 'female'`                          | `'male'`      | picks body + mask set |
| `build`                                         | `BodyBuild`                                   | `'mesomorph'` | selects matching image and masks |
| `view`                                          | `'front' \| 'back'`                           | `'front'`     | |
| `theme`                                         | `'light' \| 'dark'`                           | `'light'`     | swaps body image only |
| `width`                                         | `number \| string`                            | `'100%'`      | px number or CSS string |
| `height`                                        | `number \| string`                            | `'auto'`      | derived from body aspect ratio |
| `highlights`                                    | `{ id?, group?, intensity, color? }[]`        | `[]`          | `intensity` 0–100 |
| `color`                                         | `string`                                      | `'#ff0000'`   | global highlight color |
| `blendMode`                                     | `string`                                      | `'multiply'`  | any CSS `mix-blend-mode` |
| `hoverHighlight`                                | `boolean`                                     | `true`        | highlight on hover |
| `hoverIntensity`                                | `number`                                      | `35`          | 0–100 |
| `hoverColor`                                    | `string`                                      | muscle color  | distinct tint for the hovered muscle |
| `bodySrc`                                        | `string \| { front?, back? }`                 | bundled image | bring your own image(s) |
| `registry`                                      | `MuscleDefinition[]`                          | built-in      | custom muscle set |
| `onMuscleEnter` / `onMuscleLeave` / `onMuscleClick` | `(muscle, event) => void`                 | none          | `muscle` is `{ id, group, name }` |

## How it works

- The body is a raster image at `(0,0)` inside an `<svg>`. Each muscle is a
  `<path>` traced over it, filled with the highlight color and blended with
  `mix-blend-mode: multiply`. Intensity is the path's opacity (0–100 → 0–1).
- The `<svg>` is `isolation: isolate`, so the blend only affects the body image,
  not the page behind it.
- Image and masks share one `viewBox` (`0 0 361.16 541.87`, the 1365×2048 body at
  96 DPI), so sizing the `<svg>` scales everything together.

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
`new URL(..., import.meta.url)`. A single map requests one WebP and loads
one mask module for its gender, build and view. Changing only the theme
reuses the masks. The browser caches imported modules.

For direct ESM imports, use `js-rich-body-highlighter/lazy` to skip the
synchronous 0.2.0 registry. The main entry also exports that registry for
backward compatibility. Bundlers with tree shaking can remove it when unused.

## License

[MIT](./LICENSE)
