import type { BodyView, Gender, MuscleDefinition, Theme } from 'js-rich-body-highlighter/lazy';

// Authoring also needs incomplete views. Keep these imports out of the public
// catalog so a draft can never leak into an application or the demo.
interface Person {
  gender: Gender;
  build: string;
  ready: boolean;
}

const people = import.meta.glob<Person>('../src/bodies/*/body.json', {
  import: 'default',
  eager: true,
});
const images = import.meta.glob<string>('../src/assets/bodies/*.webp', {
  query: '?url',
  import: 'default',
  eager: true,
});
const masks = import.meta.glob<MuscleDefinition[]>('../src/bodies/*/{front,back}.json', {
  import: 'default',
});

export type EditMuscle = MuscleDefinition & { spread: number };

function makeView(person: Person, folder: string, view: BodyView) {
  const { gender } = person;
  const suffix = folder.slice(gender.length);
  const name = `${gender}-${view}${suffix}`;
  const load = masks[`../src/bodies/${folder}/${view}.json`];
  // Each view owns its edits. Muscle ids are shared across builds.
  let edits: EditMuscle[] | undefined;
  return {
    ...person,
    name,
    view,
    image(theme: Theme) {
      return images[`../src/assets/bodies/${name}-${theme}.webp`];
    },
    async muscles() {
      if (!load) return [];
      return edits ??= (await load()).map((m) => ({
        ...m,
        offset: { x: m.offset?.x ?? 0, y: m.offset?.y ?? 0 },
        spread: 0,
      }));
    },
  };
}

export const bodies = Object.entries(people).flatMap(([path, person]) => {
  const folder = path.slice('../src/bodies/'.length, -'/body.json'.length);
  return [makeView(person, folder, 'front'), makeView(person, folder, 'back')];
});
