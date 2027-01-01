import { expect, test, type Page } from '@playwright/test';
import type { MapOptions, MuscleTarget } from '../src/lazy';
import { hitPoint } from './bodies';
import { muscle, open, squares } from './map';

test.beforeEach(({ page }) => open(page));

const mount = (page: Page, options: MapOptions) => page.evaluate((options) => window.mount({
  ...options,
  onSelectionChange: (selected, change) => { window.log.push({ selected, change }); },
}), options);
const selection = (page: Page) => page.evaluate(() => window.map.getSelection());
const log = (page: Page) => page.evaluate(() => window.log.splice(0));

async function click(page: Page, id: string, side?: string) {
  const { x, y } = await hitPoint(muscle(page, id, side));
  await page.mouse.click(x, y);
}

test('groups are selected by default and survive another gender, view and build', async ({ page }) => {
  await mount(page, { selection: 'multiple' });
  await click(page, 'deltoids');
  await click(page, 'pectoralis');
  expect(await selection(page)).toEqual([{ group: 'shoulders' }, { group: 'chest' }]);
  await page.evaluate(async () => {
    window.map.update({ gender: 'female', view: 'back', build: 'endomorph' });
    await window.map.ready;
  });
  // The chest is not visible from behind, and it is not forgotten either.
  await expect(muscle(page, 'deltoids_back_female')).toHaveAttribute('data-state', 'selected');
  expect(await selection(page)).toHaveLength(2);
  await page.evaluate(() => window.map.update({ view: 'front' }));
  await expect(muscle(page, 'pectoralis_female')).toHaveAttribute('data-state', 'selected');
  expect(await log(page)).toEqual([
    { selected: [{ group: 'shoulders' }], change: { target: { group: 'shoulders' }, selected: true } },
    { selected: [{ group: 'shoulders' }, { group: 'chest' }], change: { target: { group: 'chest' }, selected: true } },
  ]);
});

test('single selection replaces, repeats to clear and starts from the default', async ({ page }) => {
  await mount(page, { selection: 'single', defaultSelected: [{ group: 'abs' }, { group: 'chest' }] });
  expect(await selection(page)).toEqual([{ group: 'abs' }]);
  await click(page, 'quadriceps');
  expect(await selection(page)).toEqual([{ group: 'quads' }]);
  await click(page, 'quadriceps');
  expect(await selection(page)).toEqual([]);
  expect((await log(page)).at(-1)).toEqual({ selected: [], change: { target: { group: 'quads' }, selected: false } });
});

test('a controlled selection only moves when the owner says so', async ({ page }) => {
  await mount(page, { selection: 'multiple', selected: [] });
  await click(page, 'pectoralis');
  expect(await selection(page)).toEqual([]);
  expect(await log(page)).toEqual([{ selected: [{ group: 'chest' }], change: { target: { group: 'chest' }, selected: true } }]);
  await page.evaluate(() => window.map.update({ selected: [{ group: 'chest' }, { group: 'chest' }, { group: 'abs' }] }));
  expect(await selection(page)).toEqual([{ group: 'chest' }, { group: 'abs' }]);
  await page.evaluate(() => window.map.clearSelection());
  expect(await selection(page)).toHaveLength(2);
  expect(await log(page)).toEqual([{ selected: [], change: { target: null, selected: false } }]);
  // Letting go continues from what was on screen.
  await page.evaluate(() => window.map.update({ selected: undefined }));
  await click(page, 'pectoralis');
  expect(await selection(page)).toEqual([{ group: 'abs' }]);
});

test('sides are selected apart and stay with the person when the body turns', async ({ page }) => {
  await mount(page, { selection: 'multiple', targetBy: 'group-side', highlights: [{ group: 'shoulders', intensity: 40 }] });
  const left = await hitPoint(muscle(page, 'deltoids', 'left'));
  expect(left.x).toBeGreaterThan(180);
  await page.mouse.click(left.x, left.y);
  expect(await selection(page)).toEqual([{ group: 'shoulders', side: 'left' }]);
  await page.mouse.move(800, 600);
  await page.evaluate(async () => { window.map.update({ view: 'back' }); await window.map.ready; });
  await expect(muscle(page, 'deltoids_back', 'left')).toHaveAttribute('data-state', 'highlighted selected');
  await expect(muscle(page, 'deltoids_back', 'right')).toHaveAttribute('data-state', 'highlighted');
  expect((await hitPoint(muscle(page, 'deltoids_back', 'left'))).x).toBeLessThan(180);
});

test('a pair of views has one selection, with one unit for all three upper back masks', async ({ page }) => {
  await mount(page, { selection: 'multiple', view: 'both', width: 720 });
  await click(page, 'rotator_cuff');
  for (const id of ['trapezius', 'upper_back', 'rotator_cuff']) {
    await expect(muscle(page, id)).toHaveAttribute('data-state', /selected/);
  }
  expect(await selection(page)).toEqual([{ group: 'upper_back' }]);
  await click(page, 'trapezius');
  expect(await selection(page)).toEqual([]);
});

test('disabled muscles keep their data and selection but take no input', async ({ page }) => {
  await mount(page, {
    selection: 'multiple', defaultSelected: [{ group: 'abs' }], tooltip: true,
    disabledTargets: [{ group: 'abs' }, { group: 'biceps', side: 'left' }],
    highlights: [{ group: 'abs', intensity: 50 }],
  });
  await page.evaluate(() => window.map.update({ onMuscleEnter: (m) => { window.log.push(m.id); } }));
  await click(page, 'rectus_abdominis');
  // Half of a pair is off limits, so the pair as a whole is.
  await click(page, 'biceps');
  expect(await log(page)).toEqual([]);
  expect(await selection(page)).toEqual([{ group: 'abs' }]);
  await expect(muscle(page, 'rectus_abdominis')).toHaveAttribute('data-state', 'highlighted selected disabled');
  await expect(muscle(page, 'rectus_abdominis')).toHaveCSS('cursor', 'auto');
  await expect(page.locator('.mm-tooltip')).toHaveCount(0);
  await page.evaluate(() => window.map.update({ targetBy: 'group-side' }));
  await click(page, 'biceps', 'right');
  expect(await selection(page)).toEqual([{ group: 'abs' }, { group: 'biceps', side: 'right' }]);
});

test('an entry without a side means both sides, and taking one out leaves the other', async ({ page }) => {
  await mount(page, { selection: 'multiple', targetBy: 'group-side', defaultSelected: [{ group: 'chest' }] });
  for (const side of ['left', 'right']) {
    await expect(muscle(page, 'pectoralis', side)).toHaveAttribute('data-state', 'selected');
  }
  await click(page, 'pectoralis', 'left');
  expect(await selection(page)).toEqual([{ group: 'chest', side: 'right' }]);
  await click(page, 'pectoralis', 'left');
  expect(await selection(page)).toEqual([{ group: 'chest', side: 'right' }, { group: 'chest', side: 'left' }]);
});

test('a click reports the muscle first, then the change, and respects a decision made in between', async ({ page }) => {
  await page.evaluate(() => window.mount({
    selection: 'multiple', highlights: [{ group: 'chest', intensity: 70 }],
    labels: { groups: { chest: 'Pecho' } },
    onMuscleClick: (m, event, info) => { window.log.push([m, event.type, info]); },
    onSelectionChange: (next) => { window.log.push(next); },
  }));
  await click(page, 'pectoralis');
  const old = { id: 'pectoralis', group: 'chest', name: 'Pectoralis major' };
  expect(await log(page)).toEqual([
    [old, 'click', { ...old, target: { group: 'chest' }, view: 'front', side: null, intensity: 70, selected: false, label: 'Pecho' }],
    [{ group: 'chest' }],
  ]);
  await page.evaluate(() => window.map.update({
    onMuscleClick: () => { window.map.clearSelection(); window.log.push('own'); },
  }));
  await click(page, 'rectus_abdominis');
  expect(await log(page)).toEqual([[], 'own']);
  await page.evaluate(() => window.map.update({ onMuscleClick: () => window.map.destroy() }));
  await click(page, 'rectus_abdominis');
  expect(await log(page)).toEqual([]);
  await expect(page.locator('svg')).toHaveCount(0);
});

test('an error in a handler is reported and does not stop the selection', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await mount(page, { selection: 'multiple' });
  await page.evaluate(() => window.map.update({ onMuscleClick: () => { throw new Error('mine'); } }));
  await click(page, 'pectoralis');
  expect(await selection(page)).toEqual([{ group: 'chest' }]);
  expect(errors).toEqual(['mine']);
});

test('defaults apply until the person acts, and a pause in selecting forgets nothing', async ({ page }) => {
  await mount(page, { selection: 'multiple', defaultSelected: [{ group: 'abs' }] });
  const set = (options: MapOptions) => page.evaluate((options) => window.map.update(options), options);
  await set({ defaultSelected: [{ group: 'chest' }] });
  expect(await selection(page)).toEqual([{ group: 'chest' }]);
  await click(page, 'quadriceps');
  await set({ defaultSelected: [{ group: 'biceps' }] });
  const picked: MuscleTarget[] = [{ group: 'chest' }, { group: 'quads' }];
  expect(await selection(page)).toEqual(picked);
  await set({ selection: 'none' });
  expect(await selection(page)).toEqual([]);
  await set({ selection: 'multiple' });
  expect(await selection(page)).toEqual(picked);
  await set({ targetBy: 'id' });
  expect(await selection(page)).toEqual([]);
});

test('selection looks: outline by default, own color and strength on request', async ({ page }) => {
  await mount(page, { selection: 'multiple', defaultSelected: [{ group: 'chest' }], highlights: [{ group: 'chest', intensity: 30 }] });
  const chest = muscle(page, 'pectoralis');
  const look = () => chest.evaluate((path: SVGPathElement) => [path.getAttribute('fill'), path.style.opacity]);
  expect(await look()).toEqual(['#ff0000', '0.3']);
  await page.evaluate(() => window.map.update({ selectedColor: '#087f5b' }));
  expect(await look()).toEqual(['#087f5b', '1']);
  await page.evaluate(() => window.map.update({ selectedColor: undefined, selectedIntensity: 65 }));
  expect(await look()).toEqual(['#ff0000', '0.65']);
  await page.evaluate(() => window.map.update({ selectedIntensity: undefined, selectedOutline: 'none' }));
  expect(await look()).toEqual(['#ff0000', '0.3']);
  await expect(page.locator('.mm-outline-layer path')).toHaveCSS('opacity', '0');
});

test('the keyboard only reaches what the crop shows', async ({ page }) => {
  await mount(page, { selection: 'multiple', crop: [{ group: 'abs' }] });
  const groups = await page.evaluate(() => window.map.getTargets().map((t) => t.target.group));
  expect(groups).toContain('abs');
  // Both arms are outside, and the gap between them is not an arm.
  // The thigh curves around the corner its bounding box puts into the frame.
  for (const group of ['shoulders', 'biceps', 'forearms', 'glutes', 'quads']) expect(groups).not.toContain(group);
  await page.evaluate(() => window.map.update({
    crop: [{ group: 'biceps', side: 'right' }],
    highlights: [{ group: 'biceps', side: 'left', intensity: 95 }, { group: 'biceps', side: 'right', intensity: 20 }],
    onMuscleClick: (_, __, info) => { window.log.push(info.intensity); },
  }));
  await click(page, 'biceps', 'right');
  expect((await log(page))[0]).toBe(20);
});

test('a click does not select once its handler changed the rules', async ({ page }) => {
  await mount(page, { selection: 'multiple' });
  for (const options of [{ disabledTargets: [{ group: 'chest' }] }, { interactive: false }, { selected: [] }] as MapOptions[]) {
    await page.evaluate((options) => window.map.update({
      disabledTargets: [], interactive: true, selected: undefined,
      onMuscleClick: () => { window.map.update(options); },
    }), options);
    await click(page, 'pectoralis');
    expect(await selection(page), JSON.stringify(options)).toEqual([]);
  }
  await page.evaluate(() => window.map.update({
    selection: 'none', targetBy: 'group', selected: undefined, onMuscleClick: () => { window.map.update({ selection: 'multiple' }); },
  }));
  await click(page, 'pectoralis');
  expect(await selection(page)).toEqual([]);
  expect(await log(page)).toEqual([]);
  // A new color is not a new rule.
  await page.evaluate(() => window.map.update({ onMuscleClick: () => { window.map.update({ color: 'green' }); } }));
  await click(page, 'pectoralis');
  expect(await selection(page)).toEqual([{ group: 'chest' }]);
});

test('a selection released during a pause is not lost', async ({ page }) => {
  await mount(page, { selection: 'multiple', selected: [{ group: 'chest' }] });
  await page.evaluate(() => {
    window.map.update({ selection: 'none' });
    window.map.update({ selected: undefined });
    window.map.update({ selection: 'multiple' });
  });
  expect(await selection(page)).toEqual([{ group: 'chest' }]);
});

test('the app hears exactly what ends up selected', async ({ page }) => {
  await mount(page, {
    selection: 'multiple', targetBy: 'group-side', defaultSelected: [{ group: 'chest' }, { group: 'chest', side: 'right' }],
  });
  await click(page, 'pectoralis', 'left');
  const [change] = (await log(page)) as { selected: MuscleTarget[] }[];
  expect(change!.selected).toEqual([{ group: 'chest', side: 'right' }]);
  expect(await selection(page)).toEqual(change!.selected);

  // A mask without a group can only go by its id.
  await page.evaluate((registry) => window.map.update({
    targetBy: undefined, registry: registry.map(({ group: _, ...mask }) => mask) as never,
  }), squares);
  await click(page, 'a');
  expect(await selection(page)).toEqual([{ id: 'a' }]);
});

test('a click never lands on something that took the place of its muscle', async ({ page }) => {
  await page.evaluate((registry) => {
    const arm = { ...registry[0]!, id: 'arm', group: 'chest' };
    return window.mount({
      registry: [{ ...arm, side: 'right' }], selection: 'multiple', targetBy: 'id-side',
      onMuscleClick: () => window.map.update({ registry: [{ ...arm, side: 'left' }] }),
      onSelectionChange: (next) => { window.log.push(next); },
    });
  }, squares);
  await page.mouse.click(60, 70);
  expect(await log(page)).toEqual([]);
  await page.evaluate((registry) => window.map.update({
    targetBy: 'group',
    onMuscleClick: () => window.map.update({ registry: [{ ...registry[0]!, id: 'arm', group: 'quads' }] }),
  }), squares);
  await page.mouse.click(60, 70);
  expect(await log(page)).toEqual([]);
});

test('clearing a controlled selection from the click handler is the only proposal', async ({ page }) => {
  await mount(page, { selection: 'multiple', selected: [{ group: 'abs' }] });
  await page.evaluate(() => window.map.update({ onMuscleClick: () => window.map.clearSelection() }));
  await click(page, 'pectoralis');
  expect(await log(page)).toEqual([{ selected: [], change: { target: null, selected: false } }]);
});

test('whatever a crop shows of a mask can be used, closed path or not', async ({ page }) => {
  for (const d of ['M10 10H210V210', 'M10 10H210V210Z']) {
    await page.evaluate(([mask, d]) => window.mount({
      registry: [{ ...mask, d }], selection: 'multiple', crop: { x: 70, y: 90, width: 80, height: 80 },
    }), [squares[0]!, d] as const);
    expect(await page.evaluate(() => window.map.getTargets().length), d).toBe(1);
    await page.mouse.click(278, 52);
    expect(await selection(page), d).toEqual([{ group: 'a' }]);
    await page.evaluate(() => window.map.destroy());
  }
});

for (const gender of ['male', 'female'] as const) {
  test(`no close-up of a ${gender} muscle offers one that is out of sight`, async ({ page }) => {
    const hidden = await page.evaluate(async (gender) => {
      const out: string[] = [];
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      for (const view of ['front', 'back'] as const) {
        const map = await window.mount({ gender, view, selection: 'multiple', targetBy: 'group-side' });
        for (const { target } of map.getTargets()) {
          map.update({ crop: [target] });
          const clip = map.element.querySelector('clipPath rect')!;
          const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((name) => Number(clip.getAttribute(name))) as [number, number, number, number];
          // Eight times finer than the map looks, cut exactly at the frame.
          [canvas.width, canvas.height] = [Math.round(width * 8), Math.round(height * 8)];
          for (const entry of map.getTargets()) {
            context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
            context.clearRect(0, 0, width, height);
            context.translate(-x, -y);
            context.fill(new Path2D(entry.element.getAttribute('d')!));
            const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
            if (!data.some((value, i) => i % 4 === 3 && value > 0)) out.push(`${JSON.stringify(target)} offers ${entry.label}`);
          }
          map.update({ crop: 'none' });
        }
        map.destroy();
      }
      return out;
    }, gender);
    expect(hidden).toEqual([]);
  });
}
