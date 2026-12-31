import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { bodies } from './bodies';

const lazy = '/@fs/' + resolve('src/lazy.ts');

async function framing(name: string) {
  const alpha = (theme: string) => sharp(resolve('src/assets/bodies', name + '-' + theme + '.webp'))
    .extractChannel('alpha').raw().toBuffer({ resolveWithObject: true });
  const { data, info: { width, height } } = await alpha('light');
  expect([width, height], name).toEqual([1365, 2048]);
  const dark = await alpha('dark');
  expect(dark.data.equals(data), name + ' alpha across themes').toBe(true);

  // The half-opacity boundary excludes the faint fringe of the outline.
  let top = height;
  let bottom = 0;
  let left = width;
  let right = 0;
  for (let y = 0; y < height; y++) {
    const row = data.subarray(y * width, (y + 1) * width);
    const start = row.findIndex(a => a >= 128);
    if (start < 0) continue;
    let end = width - 1;
    while (row[end]! < 128) end--;
    top = Math.min(top, y);
    bottom = y;
    left = Math.min(left, start);
    right = Math.max(right, end);
  }
  expect(left + right + 1, name + ' centre').toBe(width);
  return { top, bottom };
}

test('the crown, soles and centre stay aligned with the original body in both themes', async () => {
  for (const gender of ['male', 'female']) {
    for (const view of ['front', 'back']) {
      const prefix = gender + '-' + view;
      const original = await framing(prefix);
      for (const { name } of bodies.filter(b => b.gender === gender && b.build !== 'mesomorph')) {
        const file = prefix + name.slice(gender.length);
        const next = await framing(file);
        // Anti-aliased curves can cross half opacity on the next source row.
        expect(Math.abs(next.top - original.top), file + ' crown').toBeLessThanOrEqual(1);
        expect(Math.abs(next.bottom - original.bottom), file + ' soles').toBeLessThanOrEqual(1);
      }
    }
  }
});

test('each frame during a build change keeps the same bounds and a matching image and paths', async ({ page }) => {
  await page.goto('/test.html');
  await page.evaluate(async url => {
    const api: typeof import('../src/lazy') = await import(url);
    const frame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
    for (const gender of ['male', 'female'] as const) {
      for (const view of ['front', 'back'] as const) {
        const map = new api.MuscleMap(document.body, { gender, view, width: 360 });
        await map.ready;
        const svg = map.element;
        const bounds = () => JSON.stringify(svg.querySelector('image')!.getBoundingClientRect());
        const initial = bounds();
        const sample = () => {
          if (!svg.isConnected || bounds() !== initial) throw Error('Image moved during switch');
          return {
            image: svg.querySelector('image')!.getAttribute('href'),
            paths: Array.from(svg.querySelectorAll('path'), path => path.getAttribute('d')).join('|'),
          };
        };
        const builds = api.availableBuilds(gender).filter(b => b !== api.DEFAULT_BUILD);
        for (const build of [...builds, api.DEFAULT_BUILD]) {
          const previous = sample();
          map.update({ build });
          const frames = [sample()];
          let settled = false;
          const ready = map.ready.finally(() => { settled = true; });
          do {
            await frame();
            frames.push(sample());
          } while (!settled);
          await ready;
          const image = api.defaultBody(gender, view, 'light', build);
          const paths = (await api.loadMuscles(gender, view, build)).map(m => m.d).join('|');
          let switched = false;
          for (const visible of frames) {
            if (visible.image === image && visible.paths === paths) switched = true;
            else if (switched || visible.image !== previous.image || visible.paths !== previous.paths) {
              throw Error('Unmatched or stale frame for ' + image);
            }
          }
          if (!switched) throw Error('No frame for ' + image);
        }
        map.destroy();
      }
    }
  }, lazy);
});
