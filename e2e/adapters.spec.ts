import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { MapOptions, MuscleTarget } from '../src/lazy';
import type { MuscleMapElement } from '../src/web-component/define';
import type { Adapter } from './adapters/types';
import { hitPoint } from './bodies';
import { muscle } from './map';

declare global {
  interface Window {
    adapter: Adapter;
    element: MuscleMapElement;
    events: unknown[];
  }
}

const files = { react: 'react.tsx', vue: 'vue.ts', svelte: 'svelte.ts', 'web component': 'element.ts' };

/** Mounts with handlers that log, and keeps the engine on `window.map`. */
const mount = (page: Page, file: string, options: MapOptions) => page.evaluate(async ([file, options]) => {
  window.events = [];
  const { mount } = await import(`/adapters/${file}`);
  const handlers: MapOptions = {
    onReady: (map) => { window.map = map; window.events.push('ready'); },
    onSelectionChange: (next) => { window.events.push(next); },
    onMapError: (error) => { window.events.push((error as Error).name); },
  };
  const host = document.body.appendChild(document.createElement('div'));
  const adapter: Adapter = mount(host, { ...options, ...handlers });
  window.adapter = { ...adapter, set: (next) => adapter.set({ ...next, ...handlers }) };
}, [file, options] as const);
const set = (page: Page, options: MapOptions) => page.evaluate((options) => window.adapter.set(options), options);
const events = (page: Page) => page.evaluate(() => window.events.splice(0));

for (const [name, file] of Object.entries(files)) {
  test.describe(name, () => {
    test('new options, selection and the engine itself reach the app', async ({ page }) => {
      await page.goto('/test.html');
      const options: MapOptions = { view: 'both', width: 700, crop: 'body', selection: 'multiple', targetBy: 'group-side', selected: [] };
      await mount(page, file, options);
      await expect(page.locator('image')).toHaveCount(2);
      // Strict Mode mounts twice and only the map that stays gets ready.
      await expect.poll(() => events(page)).toEqual(['ready']);
      const { x, y } = await hitPoint(muscle(page, 'deltoids', 'left'));
      await page.mouse.click(x, y);
      const left: MuscleTarget = { group: 'shoulders', side: 'left' };
      expect(await events(page)).toEqual([[left]]);
      await expect(muscle(page, 'deltoids', 'left')).toHaveAttribute('aria-pressed', 'false');
      await set(page, { ...options, selected: [left] });
      await expect(muscle(page, 'deltoids_back', 'left')).toHaveAttribute('data-state', /selected/);
      expect(await page.evaluate(async () => (await window.map.exportPng({ width: 200 })).type)).toBe('image/png');

      // A parent that renders again with equal values must not reload anything.
      await set(page, { ...options, selected: [left] });
      expect(await events(page)).toEqual([]);

      // Options that are gone fall back to their defaults.
      await set(page, {});
      await expect(page.locator('image')).toHaveCount(1);
      await expect(page.locator('svg')).toHaveAttribute('viewBox', /^0 0 361\.\d+ 541\.\d+$/);
      await expect(page.locator('svg')).toHaveCSS('width', `${await page.evaluate(() => innerWidth)}px`);
      await expect(page.locator('svg')).toHaveAttribute('role', 'img');
      await page.evaluate(() => window.adapter.unmount());
      await expect(page.locator('svg')).toHaveCount(0);
    });

    test('refused options and failed loads are reported once and can be fixed', async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route('**/male-back-light.webp', (route) => route.abort());
      await page.goto('/test.html');
      await mount(page, file, { outlineWidth: -1 });
      await expect.poll(() => page.evaluate(() => window.events.length)).toBeGreaterThan(0);
      // Strict Mode tries the first mount twice. A repeated render adds nothing.
      expect(new Set(await events(page))).toEqual(new Set(['RangeError']));
      await set(page, { outlineWidth: -1 });
      await page.waitForTimeout(50);
      expect(await events(page)).toEqual([]);
      await set(page, { outlineWidth: 1 });
      await expect.poll(() => events(page)).toEqual(['ready']);
      await set(page, { view: 'back' });
      await expect.poll(() => page.evaluate(() => window.events.length)).toBe(1);
      // An error handler usually renders again. That must not start a loop.
      for (let i = 0; i < 3; i++) await set(page, { view: 'back', highlights: [{ group: 'chest', intensity: i }] });
      await page.waitForTimeout(100);
      expect(await events(page)).toHaveLength(1);
      await expect(page.locator('image')).toHaveAttribute('href', /male-front-light/);
      await set(page, { view: 'front', theme: 'dark' });
      await expect.poll(() => events(page)).toEqual(['ready']);
      expect(errors).toEqual([]);
    });
  });
}

for (const [name, file] of Object.entries(files)) {
  test(`${name}: an equal source in a new object does not repeat a failed load`, async ({ page }) => {
    await page.goto('/test.html');
    const options = (): MapOptions => ({ bodySrc: { front: 'data:image/png;base64,AA==' } });
    await mount(page, file, options());
    await expect.poll(() => page.evaluate(() => window.events.length)).toBeGreaterThan(0);
    await page.waitForTimeout(50);
    await events(page);
    for (let i = 0; i < 3; i++) await set(page, options());
    await page.waitForTimeout(100);
    expect(await events(page)).toEqual([]);
    await set(page, {});
    await expect.poll(() => events(page)).toEqual(['ready']);
  });
}

test('vue: v-model:selected works both ways', async ({ page }) => {
  await page.goto('/test.html');
  await page.evaluate(async () => {
    const { mountModel } = await import(/* @vite-ignore */ '/adapters/vue.ts' as string);
    Object.assign(window, { model: mountModel(document.body, { selection: 'multiple', selected: [{ group: 'abs' }], width: 360 }) });
  });
  await expect(muscle(page, 'rectus_abdominis')).toHaveAttribute('aria-pressed', 'true');
  const { x, y } = await hitPoint(muscle(page, 'pectoralis'));
  await page.mouse.click(x, y);
  await expect(muscle(page, 'pectoralis')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => (window as unknown as { model: { value(): unknown } }).model.value()))
    .toEqual([{ group: 'abs' }, { group: 'chest' }]);
});

test.describe('<muscle-map>', () => {
  const entry = '/@fs/' + resolve('src/web-component/index.ts');
  const define = '/@fs/' + resolve('src/web-component/define.ts');

  test.beforeEach(({ page }) => page.goto('/test.html'));

  test('keeps what was set before the element was defined', async ({ page }) => {
    const result = await page.evaluate(async (entry) => {
      document.body.innerHTML = '<muscle-map selection="multiple" width="300"></muscle-map>';
      const element = document.querySelector('muscle-map') as MuscleMapElement;
      element.highlights = [{ group: 'abs', intensity: 80 }];
      element.defaultSelected = [{ group: 'chest' }];
      element.gender = 'female';
      await import(entry);
      await element.ready;
      const abs = element.querySelector<SVGPathElement>('[data-muscle-id="rectus_abdominis_female"]');
      return { opacity: abs?.style.opacity, selected: element.instance!.getSelection() };
    }, entry);
    expect(result).toEqual({ opacity: '0.8', selected: [{ group: 'chest' }] });
  });

  test('takes attributes and properties, and removing either brings the default back', async ({ page }) => {
    const result = await page.evaluate(async (entry) => {
      await import(entry);
      const element = document.createElement('muscle-map') as MuscleMapElement;
      const attributes = {
        gender: 'female', width: '231', height: '311', color: 'orange', 'blend-mode': 'screen', 'hover-highlight': 'false',
        'hover-intensity': '78', theme: 'dark', view: 'back', crop: 'upper', tooltip: '', interactive: 'false',
        'aria-label': 'Mine', selection: 'single', 'target-by': 'group-side', outline: 'black', 'outline-width': '3',
      };
      for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
      element.highlights = [{ group: 'lats', intensity: 50 }];
      document.body.append(element);
      await element.ready;
      const read = () => {
        const svg = element.querySelector('svg')!;
        const path = svg.querySelector<SVGPathElement>('path')!;
        return [
          svg.style.width, svg.style.height, path.style.mixBlendMode, path.style.cursor, svg.getAttribute('role'),
          svg.getAttribute('aria-label'), svg.querySelector('image')!.getAttribute('href')!.split('/').pop(),
          svg.querySelectorAll('.mm-outline-layer path').length > 0, svg.querySelectorAll('clipPath').length,
        ];
      };
      const set = read();
      element.gender = 'male';
      await element.ready;
      const property = [element.gender, element.getAttribute('gender'), read()[6]];
      element.gender = undefined;
      await element.ready;
      const back = [element.gender, read()[6]];
      for (const name of Object.keys(attributes)) element.removeAttribute(name);
      await element.ready;
      const cleared = read();
      return { set, property, back, cleared };
    }, entry);
    expect(result.set).toEqual(['231px', '311px', 'screen', '', 'img', 'Mine', 'female-back-dark.webp', true, 1]);
    expect(result.property).toEqual(['male', 'female', 'male-back-dark.webp']);
    expect(result.back).toEqual(['female', 'female-back-dark.webp']);
    expect(result.cleared).toEqual(
      ['100%', 'auto', 'multiply', 'pointer', 'img', 'Muscle map, front', 'male-front-light.webp', false, 0]);
  });

  test('does not look clickable unless something happens on a click', async ({ page }) => {
    const result = await page.evaluate(async (entry) => {
      await import(entry);
      document.body.innerHTML = '<muscle-map hover-highlight="false"></muscle-map>';
      const element = document.querySelector('muscle-map') as MuscleMapElement;
      await element.ready;
      const read = () => [element.querySelector('path')!.style.cursor, element.querySelector('svg')!.getAttribute('role')];
      const plain = read();
      element.setAttribute('interactive', '');
      await element.ready;
      const log: unknown[] = [];
      element.addEventListener('muscleclick', ({ detail }) => log.push(detail.muscle.group, detail.info.view));
      element.querySelector<SVGPathElement>('[tabindex="0"]')!.focus();
      return { plain, interactive: read(), log };
    }, entry);
    expect(result).toMatchObject({ plain: ['', 'img'], interactive: ['pointer', 'toolbar'] });
  });

  test('can be registered under other names, never over somebody else', async ({ page }) => {
    const result = await page.evaluate(async ([entry, define]) => {
      customElements.define('muscle-map', class extends HTMLElement {});
      const { defineMuscleMapElement, MuscleMapElement }: typeof import('../src/web-component/define') = await import(define);
      await import(entry);
      let conflict = '';
      try { defineMuscleMapElement(); } catch (error) { conflict = (error as Error).message; }
      for (const tag of ['body-map', 'body-map-two', 'body-map']) defineMuscleMapElement(tag);
      document.body.innerHTML = '<body-map></body-map><body-map-two view="back"></body-map-two>';
      const both = [...document.body.children] as MuscleMapElement[];
      await Promise.all(both.map((element) => element.ready));
      return { conflict, ours: both.every((e) => e instanceof MuscleMapElement), images: document.querySelectorAll('image').length };
    }, [entry, define] as const);
    expect(result).toEqual({ conflict: expect.stringContaining('already defined'), ours: true, images: 2 });
  });

  test('a refused attribute rejects ready, keeps the old map and recovers', async ({ page }) => {
    const result = await page.evaluate(async (entry) => {
      await import(entry);
      document.body.innerHTML = '<muscle-map></muscle-map>';
      const element = document.querySelector('muscle-map') as MuscleMapElement;
      await element.ready;
      const events: string[] = [];
      element.addEventListener('musclemaperror', ({ detail }) => events.push(String(detail.error)));
      element.setAttribute('theme', 'sepia');
      const rejected = await element.ready.then(() => false, () => true);
      const kept = element.querySelector('image')!.getAttribute('href')!.split('/').pop();
      element.setAttribute('theme', 'dark');
      await element.ready;
      return { rejected, kept, events: events.length, after: element.querySelector('image')!.getAttribute('href')!.split('/').pop() };
    }, entry);
    expect(result).toEqual({ rejected: true, kept: 'male-front-light.webp', events: 1, after: 'male-front-dark.webp' });
  });

  test('ready stays rejected until the mistake is gone, and one mistake is one event', async ({ page }) => {
    const result = await page.evaluate(async (entry) => {
      await import(entry);
      const element = document.createElement('muscle-map') as MuscleMapElement;
      let events = 0;
      element.addEventListener('musclemaperror', () => {
        events++;
        // What an app does that keeps its state in a store.
        if (events < 5) element.highlights = [];
      });
      element.setAttribute('theme', 'sepia');
      document.body.append(element);
      const settle = () => element.ready.then(() => 'ok', (error: Error) => error.name);
      const first = await settle();
      element.width = 200;
      const second = await settle();
      const instance = element.instance;
      element.setAttribute('theme', 'dark');
      return { first, second, none: instance === null, fixed: await settle(), events, width: element.querySelector('svg')!.style.width };
    }, entry);
    expect(result).toEqual({ first: 'RangeError', second: 'RangeError', none: true, fixed: 'ok', events: 1, width: '200px' });
  });

  test('highlights is always the same list, and svgClassName survives the upgrade', async ({ page }) => {
    const result = await page.evaluate(async (entry) => {
      const early = document.body.appendChild(document.createElement('muscle-map')) as MuscleMapElement;
      early.svgClassName = 'pre';
      await import(entry);
      const element = document.createElement('muscle-map') as MuscleMapElement;
      element.highlights.push({ id: 'pectoralis', intensity: 73 });
      document.body.append(element);
      await Promise.all([early.ready, element.ready]);
      const before = early.querySelector('svg')!.getAttribute('class');
      early.svgClassName = 'next';
      await early.ready;
      return [element.querySelector<SVGPathElement>('path')!.style.opacity, before, early.querySelector('svg')!.getAttribute('class')];
    }, entry);
    expect(result).toEqual(['0.73', 'pre', 'next']);
  });

  test('a listener that changes the element decides before the click selects', async ({ page }) => {
    const result = await page.evaluate(async (entry) => {
      await import(entry);
      document.body.innerHTML = '<muscle-map selection="multiple"></muscle-map>';
      const element = document.querySelector('muscle-map') as MuscleMapElement;
      await element.ready;
      let changes = 0;
      element.addEventListener('muscleselectionchange', () => { changes++; });
      element.addEventListener('muscleclick', () => { element.disabledTargets = [{ group: 'chest' }]; });
      element.querySelector('[data-muscle-group="chest"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await element.ready;
      return { changes, selected: element.instance!.getSelection() };
    }, entry);
    expect(result).toEqual({ changes: 0, selected: [] });
  });

  test('a mistake made by a listener is not covered up by the change that woke it', async ({ page }) => {
    const result = await page.evaluate(async (entry) => {
      await import(entry);
      document.body.innerHTML = '<muscle-map></muscle-map>';
      const element = document.querySelector('muscle-map') as MuscleMapElement;
      await element.ready;
      let errors = 0;
      element.addEventListener('musclemaperror', () => { errors++; });
      element.addEventListener('muscleleave', () => { element.registry = [{ id: 'half', sidePaths: { left: 'M0 0Z' } } as never]; });
      element.querySelector('path')!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      element.registry = [];
      const settle = () => element.ready.then(() => 'ok', (error: Error) => error.name);
      const first = await settle();
      element.width = 200;
      const second = await settle();
      element.registry = undefined;
      return { first, second, errors, fixed: await settle(), width: element.querySelector('svg')!.style.width };
    }, entry);
    expect(result).toEqual({ first: 'TypeError', second: 'TypeError', errors: 1, fixed: 'ok', width: '200px' });
  });

  test('a listener can put back the very value it found', async ({ page }) => {
    const result = await page.evaluate(async (entry) => {
      await import(entry);
      document.body.innerHTML = '<muscle-map selection="multiple"></muscle-map>';
      const element = document.querySelector('muscle-map') as MuscleMapElement;
      const original = element.disabledTargets = [{ group: 'chest' }];
      await element.ready;
      element.querySelector('[data-muscle-group="biceps"]')!.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      element.addEventListener('muscleleave', () => { element.disabledTargets = original; }, { once: true });
      element.disabledTargets = [{ group: 'biceps' }];
      await element.ready;
      element.querySelector('[data-muscle-group="chest"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      return {
        disabled: element.instance!.getTargets().filter((t) => t.disabled).map((t) => t.target.group),
        selected: element.instance!.getSelection(),
      };
    }, entry);
    expect(result).toEqual({ disabled: ['chest'], selected: [] });
  });
});
