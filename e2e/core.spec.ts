import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import type { BodyBuild, Gender } from '../src/data/types';

const legacy = '/@fs/' + fileURLToPath(import.meta.resolve('body-highlighter-legacy'));
const entry = '/@fs/' + resolve('src/index.ts');
const lazy = '/@fs/' + resolve('src/lazy.ts');

test.beforeEach(async ({ page }) => {
  await page.goto('/test.html');
});

test('omitting build matches all eight highlighted 0.2.0 illustrations pixel for pixel', async ({ page }, testInfo) => {
  // Render both packages in this browser. Anti-aliasing varies across platforms.
  await page.setViewportSize({ width: 800, height: 600 });
  const result = await page.evaluate(async ([legacy, entry]) => {
    const original: typeof import('body-highlighter-legacy') = await import(legacy);
    const current: typeof import('../src/index') = await import(entry);
    const renders: Promise<void>[] = [];
    for (const api of [original, current]) {
      const row = document.body.appendChild(document.createElement('section'));
      row.style.cssText = 'position:absolute;inset:0';
      row.style.visibility = api === original ? 'visible' : 'hidden';
      for (const theme of ['light', 'dark'] as const) {
        for (const gender of ['male', 'female'] as const) {
          for (const view of ['front', 'back'] as const) {
            const host = row.appendChild(document.createElement('div'));
            host.style.cssText = 'float:left;width:200px;height:300px';
            host.style.background = theme === 'light' ? 'white' : '#10131a';
            const map = new api.MuscleMap(host, {
              gender, view, theme, width: 200,
              highlights: api.MUSCLE_GROUPS.map((group, i) => ({ group, intensity: 25 + (i * 17) % 65 })),
            });
            const image = map.element.querySelector('image') as SVGImageElement & { decode(): Promise<void> };
            renders.push('ready' in map ? map.ready : image.decode());
          }
        }
      }
    }
    await Promise.all(renders);
    return {
      keys: Object.keys(current.DEFAULT_BODIES),
      originalKeys: Object.keys(original.DEFAULT_BODIES),
      originalExports: Object.keys(original).every(key => key in current),
      masks: current.MUSCLES.length === 66 &&
        JSON.stringify(current.MUSCLES) === JSON.stringify(original.MUSCLES),
      groups: JSON.stringify(current.MUSCLE_GROUPS) === JSON.stringify(original.MUSCLE_GROUPS),
      mask: current.getMuscles('male', 'front')[0] === current.getMuscle('pectoralis'),
    };
  }, [legacy, entry] as const);
  expect(result.keys).toEqual(result.originalKeys);
  expect(result).toMatchObject({ originalExports: true, masks: true, groups: true, mask: true });

  // Use exactly the same screen coordinates for both sets of SVG paths.
  const before = await page.screenshot();
  await page.locator('section').evaluateAll(([oldRow, newRow]) => {
    oldRow!.remove();
    (newRow as HTMLElement).style.visibility = 'visible';
  });
  const after = await page.screenshot();
  const pixels = (png: Buffer) => sharp(png).ensureAlpha().raw().toBuffer();
  const [a, b] = await Promise.all([pixels(before), pixels(after)]);
  if (!a.equals(b)) {
    await testInfo.attach('npm-0.2.0', { body: before, contentType: 'image/png' });
    await testInfo.attach('current', { body: after, contentType: 'image/png' });
  }
  expect(a.equals(b), 'all RGBA channels must match the published 0.2.0').toBe(true);
});

test('getMuscles stays synchronous and directs build-only requests to loadMuscles', async ({ page }) => {
  const result = await page.evaluate(async (url) => {
    const api: typeof import('../src/index') = await import(url);
    const mask = api.getMuscle('pectoralis')!;
    const build = api.availableBuilds('male')[0]!;
    const custom = { ...mask, build, name: 'Tagged' };
    const filtered = api.getMuscles('male', 'front', [custom, mask], build);
    const name = filtered.filter(m => m.id === mask.id)[0]?.name;
    try {
      // @ts-expect-error JavaScript callers should get a clear error for a build string.
      api.getMuscles('male', 'front', build);
      return { name, hint: false };
    } catch (error) {
      return { name, hint: error instanceof TypeError && error.message.includes('loadMuscles') };
    }
  }, entry);
  expect(result).toEqual({ name: 'Tagged', hint: true });
});

test('loading a single body requests just its image and its mask module', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (req) => requests.push(new URL(req.url()).pathname));
  const result = await page.evaluate(async (url) => {
    const api: typeof import('../src/lazy') = await import(url);
    const build = api.availableBuilds('male').find(b => b !== api.DEFAULT_BUILD) ?? api.DEFAULT_BUILD;
    const map = new api.MuscleMap(document.body, { build });
    await map.ready;
    const img = api.defaultBody('male', 'front', 'light', build);
    return { file: new URL(img).pathname, count: map.element.querySelectorAll('path').length };
  }, lazy);
  expect(result.count).toBe(17);
  expect(requests.filter(path => path.endsWith('.webp'))).toEqual([result.file]);
  const masks = requests.filter(path => path.includes('/data/generated/'));
  expect(masks).toHaveLength(1);
  expect(masks[0]!.split('/').pop()).toBe(result.file.split('/').pop()!.replace('-light.webp', '.ts'));
});

test('an in-flight change keeps the visible pair and a superseded request cannot repaint it', async ({ page }) => {
  let release!: () => void;
  const paused = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/male-back-light.webp', async (route) => {
    await paused;
    await route.continue();
  });
  const request = page.waitForRequest('**/male-back-light.webp');
  const render = page.evaluate(async (url) => {
    const api: typeof import('../src/index') = await import(url);
    const map = new api.MuscleMap(document.body);
    await map.ready;
    map.update({ view: 'back' });
    const slow = map.ready;
    await new Promise<void>(resolve => document.addEventListener('switch', () => resolve(), { once: true }));
    map.update({ view: 'front', theme: 'dark' });
    map.update({ highlights: [{ group: 'chest', intensity: 71 }] });
    await Promise.all([slow, map.ready]);
  }, entry);
  await request;
  const image = page.locator('image');
  await expect(image).toHaveAttribute('href', /male-front-light.webp$/);
  await expect(page.locator('[data-muscle-id="pectoralis"]')).toHaveCount(1);
  await page.evaluate(() => document.dispatchEvent(new Event('switch')));
  await expect(image).toHaveAttribute('href', /male-front-dark.webp$/);
  release();
  await render;
  await expect(image).toHaveAttribute('href', /male-front-dark.webp$/);
  await expect(page.locator('[data-muscle-id="pectoralis"]')).toHaveCSS('opacity', '0.71');
});

test('custom sources, matching masks and paired hover events survive an update', async ({ page }) => {
  const result = await page.evaluate(async (url) => {
    const api: typeof import('../src/index') = await import(url);
    const src = api.defaultBody('male', 'back', 'dark');
    const events: string[] = [];
    const mask = api.getMuscle('pectoralis')!;
    const map = new api.MuscleMap(document.body, {
      registry: [mask], bodySrc: { front: src }, hoverColor: '#0033ff',
      onMuscleEnter: m => events.push('enter ' + m.id),
      onMuscleLeave: m => events.push('leave ' + m.id),
    });
    await map.ready;
    const path = map.element.querySelector('path')!;
    path.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    const custom = { ...mask, build: api.DEFAULT_BUILD, d: 'M1 1L2 1L2 2Z' };
    map.update({ registry: [custom, mask], bodySrc: src });
    await map.ready;
    const state = {
      same: path === map.element.querySelector('path'),
      d: path.getAttribute('d'), fill: path.getAttribute('fill'), opacity: path.style.opacity,
      src: map.element.querySelector('image')?.getAttribute('href') === src,
    };
    map.update({ registry: [] });
    await map.ready;
    map.destroy();
    return { state, events };
  }, entry);
  expect(result.state).toEqual({ same: true, d: 'M1 1L2 1L2 2Z', fill: '#0033ff', opacity: '0.35', src: true });
  expect(result.events).toEqual(['enter pectoralis', 'leave pectoralis']);
});

test('every available build keeps the hovered id and uses matching masks', async ({ page }) => {
  const result = await page.evaluate(async (url) => {
    const api: typeof import('../src/index') = await import(url);
    for (const gender of ['male', 'female'] as Gender[]) {
      let leaves = 0;
      const map = new api.MuscleMap(document.body, { gender, onMuscleLeave: () => { leaves++; } });
      await map.ready;
      const path = map.element.querySelector('path')!;
      const id = path.getAttribute('data-muscle-id');
      path.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      for (const build of [...api.availableBuilds(gender), undefined]) {
        map.update({ build });
        await map.ready;
        const chosen = build ?? api.DEFAULT_BUILD;
        const masks = await api.loadMuscles(gender, 'front', chosen);
        if (leaves || path.style.opacity !== '0.35' || !path.isConnected ||
            masks.find(m => m.id === id)?.d !== path.getAttribute('d') ||
            map.element.querySelector('image')?.getAttribute('href') !==
              api.defaultBody(gender, 'front', 'light', chosen)) return false;
      }
      map.destroy();
      if (leaves !== 1) return false;
    }
    try {
      api.defaultBody('male', 'front', 'light', 'unavailable' as BodyBuild);
      return false;
    } catch (error) {
      return error instanceof RangeError;
    }
  }, entry);
  expect(result).toBe(true);
});

test('a moving outline keeps its hover until the pointer moves or exits', async ({ page }) => {
  await page.evaluate(async (url) => {
    const api: typeof import('../src/index') = await import(url);
    const mask = { ...api.getMuscle('pectoralis')!, d: 'M50 50H120V120H50Z' };
    const map = new api.MuscleMap(document.body, {
      registry: [mask], width: 361, hoverIntensity: 80,
      onMuscleLeave: () => { document.body.dataset.left = 'yes'; },
    });
    await map.ready;
    document.addEventListener('shift', () => {
      map.update({ registry: [{ ...mask, d: 'M150 150H220V220H150Z' }] });
    });
  }, entry);
  const mask = page.locator('path');
  await page.mouse.move(65, 65);
  await expect(mask).toHaveCSS('opacity', '0.8');
  await page.evaluate(() => {
    document.dispatchEvent(new Event('shift'));
    // Reproduce the extra boundary event in engines that omit it.
    const image = document.querySelector('image');
    document.querySelector('path')!.dispatchEvent(new PointerEvent('pointerout', {
      bubbles: true, clientX: 65, clientY: 65, relatedTarget: image,
    }));
  });
  await expect(mask).toHaveAttribute('d', 'M150 150H220V220H150Z');
  await expect(mask).toHaveCSS('opacity', '0.8');
  await expect(page.locator('body')).not.toHaveAttribute('data-left', 'yes');
  await page.mouse.move(70, 70);
  await expect(mask).toHaveCSS('opacity', '0');
  await expect(page.locator('body')).toHaveAttribute('data-left', 'yes');
  await page.mouse.move(180, 180);
  await expect(mask).toHaveCSS('opacity', '0.8');
  await page.evaluate(() => document.dispatchEvent(new Event('shift')));
  await page.mouse.move(500, 300);
  await expect(mask).toHaveCSS('opacity', '0');
});

test('a failed paired change keeps both old views, supports retry and ignores superseded loads', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  const result = await page.evaluate(async url => {
    const { MuscleMap } = await import(url) as typeof import('../src/lazy');
    const maps = (['front', 'back'] as const).map(view => new MuscleMap(document.body, { view }));
    const current = () => maps.map(m => m.element.querySelector('image')?.getAttribute('href')?.split('/').pop());
    const wait = () => Promise.all(maps.map(m => m.ready));
    await wait();
    const before = current();
    MuscleMap.updateTogether(maps, { theme: 'dark', bodySrc: { back: 'data:image/png;base64,AA==' } });
    const failures = (await Promise.allSettled(maps.map(m => m.ready))).map(r => r.status);
    const retained = current();
    MuscleMap.updateTogether(maps, { bodySrc: undefined });
    await wait();
    const retry = current();
    MuscleMap.updateTogether(maps, { gender: 'female' });
    const slow = wait();
    MuscleMap.updateTogether(maps, { gender: 'male', theme: 'light' });
    await Promise.all([slow, wait()]);
    return { before, failures, retained, retry, last: current() };
  }, lazy);
  expect(result.failures).toEqual(['rejected', 'rejected']);
  expect(result.retained).toEqual(result.before);
  expect(result.retry).toEqual(['male-front-dark.webp', 'male-back-dark.webp']);
  expect(result.last).toEqual(result.before);
  expect(errors).toEqual([]);
});
