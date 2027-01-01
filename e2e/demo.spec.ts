import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import { DEFAULT_BLEND_MODE, DEFAULT_COLOR } from '../src/lazy';
import { bodies, hitPoint } from './bodies';

const url = 'http://127.0.0.1:5181/';
const option = (page: Page, id: string, value: string) => page.locator(`#${id} [data-value="${value}"]`);
const muscle = (page: Page, group: string) => page.locator(`#map [data-muscle-group="${group}"]`).first();

async function open(page: Page) {
  await page.goto(url);
  await expect(muscle(page, 'chest')).toHaveAttribute('data-state', /highlighted/);
  await expect(page.locator('#zoom')).toHaveText('100%');
  await expect(page.locator('#names button:visible')).toHaveCount(6);
}

// Check the rendered state, including the SVG overlay drawn by the map itself.
async function noFocusRings(page: Page) {
  const diagnostics = await page.evaluate(() => {
    const issues: string[] = [];
    for (const node of document.querySelectorAll(
      ':focus, :focus-within, :hover, [role=option][data-active]',
    )) {
      for (const pseudo of [null, '::before', '::after']) {
        const css = getComputedStyle(node, pseudo);
        if (css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) > 0) {
          issues.push(node.id + node.tagName + ' outline ' + css.outline);
        }
        if (node.matches(':focus') && css.boxShadow !== 'none') {
          issues.push(node.id + node.tagName + ' shadow ' + css.boxShadow);
        }
      }
    }
    for (const node of document.querySelectorAll('.mm-focus-layer path, .mm-outline-layer path')) {
      const css = getComputedStyle(node);
      if (node.getClientRects().length && css.stroke !== 'none' && Number(css.opacity) > 0) {
        issues.push('SVG ring ' + css.stroke);
      }
    }
    return issues;
  });
  expect(diagnostics).toEqual([]);
}

test('every visit starts light, including reload after a manual theme change on a dark system', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page);
  const image = page.locator('#map image');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(image).toHaveAttribute('href', /-light\.webp$/);
  await page.locator('#theme').click();
  await expect(image).toHaveAttribute('href', /-dark\.webp$/);
  await page.reload();
  await expect(image).toHaveAttribute('href', /-light\.webp$/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('workout picker opens and dismisses without changing the workout or clearing edits', async ({
  page,
}) => {
  await open(page);
  const trigger = page.getByRole('combobox', { name: /Sample workout/ });
  const menu = page.getByRole('listbox', { name: 'Workouts' });
  await expect(page.locator('select, [title]')).toHaveCount(0);
  await page.locator('[data-name=chest]').click();
  await trigger.click();
  await noFocusRings(page);
  await expect(menu.getByRole('option')).toHaveCount(9);
  await expect(menu.getByRole('option', { selected: true })).toHaveAccessibleName('Full body');
  await expect(menu.getByRole('option', { name: 'Push', exact: true })).toHaveAccessibleDescription(
    /Chest, shoulders, triceps/,
  );
  await page.locator('#heading').click();
  await expect(menu).toBeHidden();
  await trigger.click();
  await trigger.press('ArrowDown');
  await trigger.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toHaveText('Full body');
  await expect(muscle(page, 'chest')).toHaveCSS('opacity', '0.45');
  await trigger.click();
  await menu.getByRole('option', { name: 'Pull', exact: true }).click();
  await expect(trigger).toHaveText('Pull');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await expect(menu).toBeHidden();
  await expect(page.locator('#map .mm-view')).toHaveAttribute('data-view', 'back');
  await noFocusRings(page);
});

test('keyboard navigates the popup with focus on the combobox and commits only on confirmation', async ({
  page,
}) => {
  await open(page);
  const trigger = page.locator('#workout');
  const list = page.locator('#workout-list');
  await page.locator('#previous').focus();
  await page.keyboard.press('Tab');
  await expect(trigger).toBeFocused();
  await expect(trigger).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await noFocusRings(page);
  await page.keyboard.press('Space');
  await expect(list).toBeVisible();
  await page.keyboard.press('End');
  await expect(trigger).toHaveAttribute('aria-activedescendant', 'workout-8');
  await expect(list.getByRole('option', { selected: true })).toHaveAccessibleName('Full body');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  await expect(trigger).toHaveAttribute('aria-activedescendant', 'workout-1');
  await noFocusRings(page);
  await page.keyboard.press('Enter');
  await expect(trigger).toHaveText('Push');
  await expect(trigger).toBeFocused();
  await expect(list).toBeHidden();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.type('leg');
  await expect(trigger).toHaveAttribute('aria-activedescendant', 'workout-3');
  await page.keyboard.press('Space');
  await expect(trigger).toHaveText('Legs');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.locator('#next')).toBeFocused();
  await expect(list).toBeHidden();
});

test('focus stays visible without rings across the page and pointer input leaves no keyboard highlight', async ({
  page,
}) => {
  await open(page);
  await page.locator('#loads summary').click();
  const borders = () =>
    page.locator('button, a, summary, #port, #setup, .picker').evaluateAll(nodes =>
      nodes.map(node => {
        const style = getComputedStyle(node);
        return [style.borderBlockStart, style.borderBlockEnd, style.borderLeft, style.borderRight].map(
          border => (border.startsWith('0px') ? '' : border),
        );
      }),
    );
  const idleBorders = await borders();
  await page.locator('#links a').first().focus();
  const visited = new Set<string>();
  for (let index = 0; index < 72; index++) {
    await page.keyboard.press('Tab');
    await noFocusRings(page);
    expect(await borders()).toEqual(idleBorders);
    const group = await page.evaluate(() => {
      const focused = document.activeElement!;
      return (
        focused
          .closest('nav, #port, #names, .tools, .selection, #loads, .byline, #setup, footer')
          ?.getAttribute('id') || focused.closest('nav, .tools, .selection, .byline, footer')?.tagName
      );
    });
    if (group) visited.add(group);
    if (group === 'FOOTER') break;
  }
  for (const name of ['NAV', 'port', 'names', 'loads', 'setup', 'FOOTER']) expect(visited).toContain(name);
  await page.locator('#port').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowDown');
  const focused = page.locator('#map [data-state~=focused]').first();
  await expect(focused).toBeAttached();
  await expect(focused).not.toHaveCSS('fill', 'rgb(255, 0, 0)');
  await noFocusRings(page);
  await page.locator('[data-name=chest]').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-input', 'keyboard');
  await noFocusRings(page);
  const point = await hitPoint(muscle(page, 'chest'));
  await page.mouse.click(point.x, point.y);
  await noFocusRings(page);
});

test('full body loads just the front and keeps three intensities in both rendering modes', async ({
  page,
}) => {
  const files = new Set<string>();
  page.on('request', request => files.add(new URL(request.url()).pathname));
  await open(page);
  expect([...files].filter(path => path.endsWith('.webp'))).toEqual([
    expect.stringMatching(/\/assets\/bodies\/male-front-light\.webp$/),
  ]);
  expect([...files].filter(path => path.includes('/data/generated/'))).toEqual([
    expect.stringMatching(/\/data\/generated\/male-front\.ts$/),
  ]);
  await expect(page.locator('#workout')).toHaveText('Full body');
  await expect(page.locator('#port')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#picks button')).toHaveCount(19);
  const code = page.locator('#code');
  await expect(code).toContainText("crop: 'body'");
  await expect(code).not.toContainText(
    /selection:|selectedColor:|blendMode:|theme:|build:|gender:|view:|colorScale:/,
  );
  const tones = [
    ['chest', 70],
    ['abs', 45],
    ['biceps', 24],
  ] as const;
  for (const [group, intensity] of tones) {
    const path = muscle(page, group);
    await expect(path).toHaveAttribute('fill', DEFAULT_COLOR);
    await expect(path).toHaveCSS('mix-blend-mode', DEFAULT_BLEND_MODE);
    await expect(path).toHaveCSS('opacity', String(intensity / 100));
    await expect(page.locator(`[data-name=${group}]`)).toContainText(intensity + '%');
    await expect(code).toContainText(`group: '${group}', intensity: ${intensity}`);
  }
  await option(page, 'fill', 'flat').click();
  await expect(code).toContainText("blendMode: 'normal'");
  const fills = new Set<string | null>();
  for (const [group, intensity] of tones) {
    const path = muscle(page, group);
    await expect(path).toHaveCSS('mix-blend-mode', 'normal');
    await expect(path).toHaveCSS('opacity', '1');
    await expect(code).toContainText(`group: '${group}', intensity: ${intensity}`);
    fills.add(await path.getAttribute('fill'));
  }
  expect(fills.size).toBe(3);
  await option(page, 'fill', 'blended').click();
  await expect(muscle(page, 'abs')).toHaveCSS('opacity', '0.45');
  await expect(muscle(page, 'abs')).toHaveAttribute('fill', DEFAULT_COLOR);
});

test('presets restore framing, choose a view and keep their own load values', async ({ page }) => {
  await open(page);
  const picker = page.locator('#workout');
  await expect(page.locator('#workout-list [role=option]')).toHaveCount(9);
  await page.locator('#plus').click();
  await expect(page.locator('#names')).toBeHidden();
  await page.locator('#next').click();
  await expect(picker).toHaveText('Push');
  await expect(page.locator('#zoom')).toHaveText('100%');
  await expect(page.locator('#names button:visible')).toHaveCount(4);
  await expect(muscle(page, 'quads')).toHaveCSS('opacity', '0');
  await expect(muscle(page, 'serratus')).toHaveCSS('opacity', '0.24');
  await page.locator('#next').click();
  await expect(picker).toHaveText('Pull');
  await expect(page.locator('#map image')).toHaveAttribute('href', /male-back-light.webp$/);
  await expect(muscle(page, 'lats')).toHaveCSS('opacity', '0.7');
  await page.locator('#previous').click();
  await expect(picker).toHaveText('Push');
  await picker.click();
  await page.getByRole('option', { name: 'Legs', exact: true }).click();
  await expect(muscle(page, 'quads')).toHaveCSS('opacity', '0.7');
  await expect(muscle(page, 'adductors')).toHaveCSS('opacity', '0.45');
  await expect(muscle(page, 'chest')).toHaveCSS('opacity', '0');
  await expect(page.locator('#code')).not.toContainText("group: 'chest'");
});

test('all six examples omit defaults and only show crop coordinates after manual framing', async ({
  page,
}) => {
  await open(page);
  await expect(page.locator('footer').getByRole('link', { name: 'LinkedIn' })).toHaveAttribute(
    'href',
    'https://www.linkedin.com/in/spacenear-cr/',
  );
  const code = page.locator('#code');
  await option(page, 'gender', 'male').click();
  await option(page, 'view', 'front').click();
  await page.locator('#clear').click();
  await page.setViewportSize({ width: 820, height: 1000 });
  await expect(page.locator('#tabs button')).toHaveCount(6);
  for (const tab of await page.locator('#tabs button').all()) {
    await tab.click();
    await expect(code).toContainText("crop: 'body'");
    await expect(code).not.toContainText(
      /gender:|view:|theme:|build:|highlights:|blendMode:|defaultSelected:|selectedColor:/,
    );
  }
  await option(page, 'tabs', 'JavaScript').click();
  await page.locator('#port').focus();
  await page.keyboard.press('+');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(code).toContainText('crop: {');
  await expect(code).not.toContainText(/\.\d{2}/);
  await page.locator('#fit').click();
  await expect(code).toContainText("crop: 'body'");
});

test('labels and paths cycle intensity, split a pair and remove individual highlights', async ({ page }) => {
  await open(page);
  const chest = page.locator('[data-name=chest]');
  const code = page.locator('#code');
  for (const level of [45, 24, 0]) {
    await chest.click();
    await expect(chest).toContainText(level + '%');
    await expect(muscle(page, 'chest')).toHaveCSS('opacity', String(level / 100));
  }
  await expect(code).not.toContainText("group: 'chest'");
  const point = await hitPoint(muscle(page, 'chest'));
  await page.mouse.click(point.x, point.y);
  await expect(chest).toContainText('70%');
  await option(page, 'target', 'group-side').click();
  await chest.click();
  await expect(code).toContainText("group: 'chest', side: 'left', intensity: 45");
  await expect(code).toContainText("group: 'chest', side: 'right', intensity: 70");
  const right = page.locator('#map [data-muscle-group=chest][data-side=right]');
  await right.focus();
  await page.keyboard.press('Space');
  await expect(code).toContainText("group: 'chest', intensity: 45");
  await expect(code).not.toContainText("group: 'chest', side:");
  await chest.click();
  await page.locator('#loads summary').click();
  await page.getByRole('button', { name: 'Remove Left chest' }).click();
  await expect(code).not.toContainText("group: 'chest', side: 'left'");
  await expect(code).toContainText("group: 'chest', side: 'right', intensity: 45");
  await option(page, 'target', 'group').click();
  await expect(code).toContainText("group: 'chest', intensity: 45");
  await page.keyboard.press('Escape');
  await expect(page.locator('#picks button')).toHaveCount(0);
  await page.locator('#reset').click();
  await expect(code).toContainText("group: 'chest', intensity: 70");
  await expect(page.locator('#picks button')).toHaveCount(19);
});

test('zoom, drag and keyboard move the crop without clicking through or trapping page scroll', async ({
  page,
}) => {
  await open(page);
  const svg = page.locator('#map svg');
  const crop = () => svg.getAttribute('viewBox');
  const initial = await crop();
  const point = await hitPoint(muscle(page, 'chest'));
  await page.mouse.move(point.x, point.y);
  await page.mouse.wheel(0, -120);
  await expect.poll(crop).not.toBe(initial);
  const moved = () => page.locator('#map .mm-view').getAttribute('transform');
  const before = await moved();
  await page.mouse.down();
  await page.mouse.move(point.x + 32, point.y + 85, { steps: 6 });
  await page.mouse.up();
  await expect.poll(moved).not.toBe(before);
  await expect(page.locator('#picks button')).toHaveCount(19);

  await page.locator('#port').focus();
  for (let i = 0; i < 8; i++) await page.keyboard.press('+');
  await expect(page.locator('#zoom')).toHaveText('800%');
  await expect(page.locator('#leaders')).toBeHidden();
  await expect(page.locator('#names')).toBeHidden();
  await expect(page.locator('#code')).toContainText('crop: {');
  const frame = await page.locator('#port').boundingBox();
  const panel = await page.locator('#plate .tools').boundingBox();
  expect(frame!.x).toBeCloseTo(panel!.x);
  expect(frame!.width).toBeCloseTo(panel!.width);
  const closeUp = await moved();
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(moved).not.toBe(closeUp);
  await page.keyboard.press('-');
  await expect(page.locator('#zoom')).toHaveText('593%');
  await page.keyboard.press('0');
  await expect(page.locator('#zoom')).toHaveText('100%');
  const onBody = await hitPoint(muscle(page, 'chest'));
  await page.mouse.move(onBody.x, onBody.y);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
});

test('gender and build switches keep the last complete frame until the new drawing is ready', async ({
  page,
}) => {
  await open(page);
  await option(page, 'gender', 'female').click();
  await option(page, 'view', 'back').click();
  await expect(page.locator('#map image')).toHaveAttribute('href', /female-back-light\.webp$/);
  const next = bodies.find(b => b.gender === 'female' && b.build !== 'mesomorph')!;
  const suffix = next.name.slice(next.gender.length);
  const file = `**/female-back${suffix}-light.webp`;
  let release!: () => void;
  const delayed = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.route(file, async route => {
    await delayed;
    await route.continue();
  });
  const image = page.locator('#map image');
  const old = await muscle(page, 'lats').getAttribute('d');
  const loading = page.waitForRequest(file);
  await option(page, 'build', next.build).click();
  try {
    await loading;
    await expect(image).toHaveAttribute('href', /female-back-light\.webp$/);
    await expect(muscle(page, 'lats')).toHaveAttribute('d', old!);
    await expect(page.locator('#leaders circle')).toHaveCount(6);
  } finally {
    release();
  }
  await expect(image).toHaveAttribute('href', new RegExp(`female-back${suffix}-light.webp$`));
  await expect(muscle(page, 'lats')).not.toHaveAttribute('d', old!);
  await option(page, 'gender', 'male').click();
  const match = bodies.find(b => b.gender === 'male' && b.build === next.build);
  await expect(page.locator('#build [aria-pressed=true]')).toHaveAttribute(
    'data-value',
    match?.build ?? 'mesomorph',
  );
  await expect(image).toHaveAttribute('href', new RegExp(`/male-back${match ? suffix : ''}-light.webp$`));
  await expect(muscle(page, 'lats')).toHaveAttribute('data-state', /highlighted/);
});

test('examples can be copied and PNG uses the current crop', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  await page.locator('#fit').click();
  await expect(page.locator('#code')).toContainText("crop: 'body'");
  const download = page.waitForEvent('download');
  await page.locator('#save').click();
  const file = readFileSync(await (await download).path());
  expect(await sharp(file).metadata()).toMatchObject({ format: 'png', width: 1045, height: 1996 });
  await page.getByRole('link', { name: 'Get started' }).click();
  await page.locator('#copy-command').click();
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await expect.poll(clipboard).toBe('npm install js-rich-body-highlighter');
  for (const [name, entry] of Object.entries({
    React: '/react',
    Vue: '/vue',
    Svelte: '/svelte',
    'Web Component': '/web-component',
    Angular: 'CUSTOM_ELEMENTS_SCHEMA',
    JavaScript: '/lazy',
  })) {
    await option(page, 'tabs', name).click();
    await expect(page.locator('#code')).toContainText(entry);
    await expect(page.locator('#code')).toContainText("group: 'lats'");
  }
  await page.locator('#copy').click();
  await expect.poll(clipboard).toBe(await page.locator('#code').textContent());
});

test.describe('phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('compact picker scrolls on a short screen, closes on selection and outside tap', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 590 });
    await open(page);
    const trigger = page.locator('#workout');
    const menu = page.getByRole('listbox');
    await trigger.tap();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(menu).toBeInViewport({ ratio: 1 });
    await noFocusRings(page);
    const last = menu.getByRole('option', { name: 'Upper body', exact: true });
    await expect(menu).toHaveCSS('transform', 'none');
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
    await last.tap();
    await expect(trigger).toHaveText('Upper body');
    await expect(menu).toBeHidden();
    await trigger.tap();
    await expect(menu.getByRole('option', { selected: true })).toBeInViewport({ ratio: 1 });
    await page.locator('#heading').tap();
    await expect(menu).toBeHidden();
    await page.locator('#names button').first().tap();
    await noFocusRings(page);
    expect(
      await trigger.evaluate(el => getComputedStyle(el).getPropertyValue('-webkit-tap-highlight-color')),
    ).toBe('rgba(0, 0, 0, 0)');
  });

  test('tap and theme changes keep the same muscles across all builds', async ({ page }) => {
    await open(page);
    await expect(page.locator('#port')).toBeInViewport({ ratio: 1 });
    await page.locator('#clear').tap();
    await page.evaluate(() => scrollTo(0, 0));
    const point = await hitPoint(muscle(page, 'chest'));
    await page.touchscreen.tap(point.x, point.y);
    await expect(page.locator('.mm-tooltip')).toHaveText('Chest · 70%');
    await page.locator('#theme').tap();
    await expect(page.locator('#map image')).toHaveAttribute('href', /male-front-dark.webp$/);
    await expect(page.locator('#code')).toContainText("theme: 'dark'");
    for (const gender of ['male', 'female'] as const) {
      await option(page, 'gender', gender).tap();
      const available = bodies.filter(b => b.gender === gender);
      const list = page.getByRole('group', { name: 'Build' }).getByRole('button');
      expect((await list.evaluateAll(els => els.map(el => el.getAttribute('data-value')))).sort()).toEqual(
        available.map(b => b.build).sort(),
      );
      for (const { name, build } of available) {
        await option(page, 'build', build).tap();
        const file = gender + '-front' + name.slice(gender.length) + '-dark.webp';
        await expect(page.locator('#map image')).toHaveAttribute('href', new RegExp('/' + file + '$'));
        await expect(page.locator('#picks')).toHaveText('Chest 70%');
        await expect(muscle(page, 'chest')).toHaveAttribute('data-state', /highlighted/);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      }
    }
    await page.setViewportSize({ width: 320, height: 640 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  });

  test('two fingers zoom and pan, one finger scrolls the page', async ({ page }) => {
    await open(page);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...xs: number[]) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: xs.map((x, id) => ({ x, y: 360, id })),
      });
    await touch('touchStart', 160, 230);
    await touch('touchMove', 95, 295);
    await expect
      .poll(async () => parseInt((await page.locator('#zoom').textContent())!))
      .toBeGreaterThan(100);
    const offset = () => page.locator('#map .mm-view').getAttribute('transform');
    const before = await offset();
    await touch('touchMove', 130, 330);
    await touch('touchEnd');
    await expect.poll(offset).not.toBe(before);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 190, y: 420 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 190, y: 290 }] });
    await touch('touchEnd');
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  });
});
