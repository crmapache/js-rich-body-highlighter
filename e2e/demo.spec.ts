import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import sharp from 'sharp';
import type { MuscleDefinition } from '../src';
import { bodies, hitPoint, read } from './bodies';

const url = 'http://127.0.0.1:5181/';
const image = (view: string) => `#map [data-view="${view}"] image`;

test.use({ hasTouch: true, viewport: { width: 320, height: 640 } });

test('phone demo shows only available builds and keeps a muscle selected across switches', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  for (const gender of ['male', 'female'] as const) {
    await page.locator(`#gender-seg button[data-value="${gender}"]`).tap();
    const available = bodies.filter(b => b.gender === gender);
    const buttons = page.getByRole('group', { name: 'Build' }).getByRole('button');
    expect((await buttons.evaluateAll(els => els.map(el => el.getAttribute('data-value')))).sort())
      .toEqual(available.map(b => b.build).sort());

    await page.getByRole('button', { name: 'Mesomorph' }).tap();
    const focus = read<MuscleDefinition[]>(`${gender}/front.json`).find(m => m.group === 'quads')!;
    const path = page.locator(`#map [data-muscle-id="${focus.id}"]`);
    await expect(path).toHaveCount(1);
    const point = await hitPoint(path);
    await page.touchscreen.tap(point.x, point.y);
    await expect(page.locator('#picked')).toHaveText('Quads');
    await page.locator('#theme-seg button[data-value="dark"]').tap();
    for (const { name, build } of available) {
      const button = page.locator(`#build-seg button[data-value="${build}"]`);
      await button.tap();
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      for (const view of ['front', 'back']) {
        const file = gender + '-' + view + name.slice(gender.length) + '-dark.webp';
        await expect(page.locator(image(view))).toHaveAttribute('href', new RegExp('/' + file + '$'));
      }
      await expect(page.locator('#map svg')).toBeInViewport({ ratio: 1 });
      await expect(page.locator('#picked')).toHaveText('Quads');
      await expect(path).toHaveAttribute('data-state', /selected/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    }
    await page.getByRole('button', { name: 'Push', exact: true }).tap();
    await expect(page.locator('#picked')).toHaveText('Select any muscle');
    await expect(path).toHaveCSS('opacity', '0');
  }
  expect(errors).toEqual([]);
});

test('gender switches keep the selected build when available and announce a fallback otherwise', async ({ page }) => {
  await page.goto(url);
  for (const { gender, build, name } of bodies) {
    await page.locator(`#gender-seg [data-value="${gender}"]`).tap();
    await page.locator(`#build-seg [data-value="${build}"]`).tap();
    const suffix = name.slice(gender.length);
    await expect(page.locator(image('front'))).toHaveAttribute('href', new RegExp(`/${gender}-front${suffix}-light.webp$`));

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
      await expect(page.locator(image(view))).toHaveAttribute('href', new RegExp('/' + expected + '$'));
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
  await page.goto(url);
  await page.locator('#gender-seg [data-value="male"]').tap();
  const front = page.locator(image('front'));
  const back = page.locator(image('back'));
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

test('every option changes the map and the code next to it', async ({ page }) => {
  await page.goto(url);
  const code = page.locator('#code');
  const svg = page.locator('#map svg');
  const pick = (group: string, value: string) => page.locator(`#${group}-seg [data-value="${value}"]`).tap();
  await expect(page.locator('#map image')).toHaveCount(2);

  await pick('color', 'scale');
  await expect(page.locator('#legend')).toBeVisible();
  await expect(code).toContainText("colorScale: ['#ffe08a', '#f8961e', '#d00000'],");

  await pick('target', 'group-side');
  const arm = page.locator('#map [data-muscle-id="biceps"][data-side="left"]');
  const { x, y } = await hitPoint(arm);
  await page.touchscreen.tap(x, y);
  await expect(page.locator('#map svg')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#picked')).toHaveText('Biceps, left');
  await expect(page.locator('.mm-tooltip')).toHaveText('Biceps, left');

  const whole = await svg.getAttribute('viewBox');
  await pick('crop', 'selected');
  await expect(svg).not.toHaveAttribute('viewBox', whole!);
  await expect(code).toContainText("crop: [{ group: 'biceps', side: 'left' }],");
  await page.locator('#clear').tap();
  await expect(svg).toHaveAttribute('viewBox', whole!);

  await pick('extra', 'tooltip');
  await expect(code).not.toContainText('tooltip');
  await pick('extra', 'outline');
  await expect(page.locator('.mm-outline-layer path').first()).toHaveAttribute('stroke', '#161a22');
  await pick('view', 'back');
  await expect(page.locator('#map image')).toHaveCount(1);

  const download = page.waitForEvent('download');
  await page.locator('#save').tap();
  const file = readFileSync(await (await download).path());
  expect(await sharp(file).metadata()).toMatchObject({ format: 'png', width: 1045, height: 1996 });
});
