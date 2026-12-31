import { expect, test } from '@playwright/test';
import type { MuscleDefinition } from '../src';
import { bodies, hitPoint, read } from './bodies';

test.use({ hasTouch: true, viewport: { width: 320, height: 640 } });

test('phone demo shows only available builds and keeps a muscle pinned across switches', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('http://127.0.0.1:5181/');
  for (const gender of ['male', 'female'] as const) {
    await page.locator(`#gender-seg button[data-value="${gender}"]`).tap();
    const available = bodies.filter(b => b.gender === gender);
    const buttons = page.getByRole('group', { name: 'Build' }).getByRole('button');
    expect((await buttons.evaluateAll(els => els.map(el => el.getAttribute('data-value')))).sort())
      .toEqual(available.map(b => b.build).sort());

    await page.getByRole('button', { name: 'Mesomorph' }).tap();
    const focus = read<MuscleDefinition[]>(`${gender}/front.json`).find(m => m.group === 'quads')!;
    const path = page.locator(`#map-front [data-muscle-id="${focus.id}"]`);
    const point = await hitPoint(path);
    await page.touchscreen.tap(point.x, point.y);
    await expect(page.locator('#hover-name')).toHaveText(focus.name);
    await page.locator('#theme-seg button[data-value="dark"]').tap();
    for (const { name, build } of available) {
      const button = page.locator(`#build-seg button[data-value="${build}"]`);
      await button.tap();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      for (const view of ['front', 'back']) {
        const image = page.locator(`#map-${view} image`);
        const file = gender + '-' + view + name.slice(gender.length) + '-dark.webp';
        await expect(image).toHaveAttribute('href', new RegExp('/' + file + '$'));
        await expect(page.locator(`#map-${view}`)).toBeInViewport({ ratio: 1 });
      }
      await expect(page.locator('#hover-name')).toHaveText(focus.name);
      await expect(path).toHaveCSS('opacity', '0.8');
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    }
    await page.getByRole('button', { name: 'Push', exact: true }).tap();
    await expect(page.locator('#hover-name')).toHaveText('Select a muscle to pin it');
    await expect(path).toHaveCSS('opacity', '0');
  }
  expect(errors).toEqual([]);
});

test('gender switches keep the selected build when available and announce a fallback otherwise', async ({ page }) => {
  await page.goto('http://127.0.0.1:5181/');
  for (const { gender, build, name } of bodies) {
    await page.locator(`#gender-seg [data-value="${gender}"]`).tap();
    await page.locator(`#build-seg [data-value="${build}"]`).tap();
    const suffix = name.slice(gender.length);
    await expect(page.locator('#map-front image')).toHaveAttribute('href', new RegExp(`/${gender}-front${suffix}-light.webp$`));

    const next = gender === 'female' ? 'male' : 'female';
    const match = bodies.find(body => body.gender === next && body.build === build);
    await page.locator(`#gender-seg [data-value="${next}"]`).tap();
    const selected = page.locator('#build-seg [aria-pressed="true"]');
    await expect(selected).toHaveAttribute('data-value', match ? build : 'mesomorph');
    if (match) {
      await expect(page.locator('.notice')).toBeHidden();
    } else {
      await expect(page.locator(`#build-seg [data-value="${build}"]`)).toHaveCount(0);
      await expect(page.locator('.notice')).toHaveText(`No ${next} ${build} available. Showing the mesomorph.`);
    }
    for (const view of ['front', 'back']) {
      const expected = `${next}-${view}${match ? suffix : ''}-light.webp`;
      await expect(page.locator(`#map-${view} image`)).toHaveAttribute('href', new RegExp('/' + expected + '$'));
    }
  }
});

test('the demo waits for both views and never shows two different builds', async ({ page }) => {
  const gender = 'male';
  const next = bodies.find(b => b.gender === gender && b.build !== 'mesomorph');
  test.skip(!next, 'Needs a second male build');
  const suffix = next!.name.slice(gender.length);
  const target = `**/male-back${suffix}-light.webp`;
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  await page.route(target, async route => {
    await delayed;
    await route.continue();
  });
  await page.goto('http://127.0.0.1:5181/');
  await page.locator('#gender-seg [data-value="male"]').tap();
  const front = page.locator('#map-front image');
  const back = page.locator('#map-back image');
  await expect(front).toHaveAttribute('href', /\/male-front-light.webp$/);
  await expect(back).toHaveAttribute('href', /\/male-back-light.webp$/);
  const loaded = page.waitForEvent('requestfinished', {
    predicate: req => req.url().endsWith(`/male-front${suffix}-light.webp`),
  });
  const slow = page.waitForRequest(target);
  await page.locator(`#build-seg [data-value="${next!.build}"]`).tap();
  try {
    await Promise.all([loaded, slow]);
    // The front image can already be painted. The back is still in flight.
    await page.evaluate(async () => {
      for (let i = 0; i < 4; i++) await new Promise<number>(resolve => requestAnimationFrame(resolve));
    });
    await expect(front).toHaveAttribute('href', /\/male-front-light.webp$/);
    await expect(back).toHaveAttribute('href', /\/male-back-light.webp$/);
  } finally {
    release();
  }
  await expect(front).toHaveAttribute('href', new RegExp(`/male-front${suffix}-light.webp$`));
  await expect(back).toHaveAttribute('href', new RegExp(`/male-back${suffix}-light.webp$`));
});
