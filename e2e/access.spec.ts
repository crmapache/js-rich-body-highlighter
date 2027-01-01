import { expect, test, type Page } from '@playwright/test';
import { hitPoint } from './bodies';
import { engines, muscle, open, squares } from './map';

test.beforeEach(({ page }) => open(page));

const focused = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? null);

test('a picture is one named image without tab stops', async ({ page }) => {
  await page.evaluate(() => window.mount());
  await expect(page.getByRole('img', { name: 'Muscle map, front' })).toHaveCount(1);
  expect(await page.locator('svg [tabindex]').count()).toBe(0);
  await page.evaluate(async () => {
    window.map.update({ view: 'both', interactive: false, selection: 'multiple', onMuscleClick: () => window.log.push('click') });
    await window.map.ready;
  });
  await expect(page.getByRole('img', { name: 'Muscle map, front and back' })).toHaveCount(1);
  const { x, y } = await hitPoint(muscle(page, 'pectoralis'));
  await page.mouse.click(x, y);
  expect(await page.evaluate(() => window.log)).toEqual([]);
  await expect(muscle(page, 'pectoralis')).toHaveCSS('cursor', 'auto');
  await expect(muscle(page, 'pectoralis')).toHaveCSS('opacity', '0');
});

test('the keyboard walks all muscles from one tab stop, head to toe', async ({ page }) => {
  await page.evaluate(async () => {
    const before = document.body.appendChild(document.createElement('button'));
    before.textContent = 'before';
    await window.mount({
      selection: 'multiple',
      onMuscleEnter: (m, event) => window.log.push(`enter ${m.group} ${event?.type}`),
      onMuscleLeave: (m, event) => window.log.push(`leave ${m.group} ${event?.type}`),
      onSelectionChange: (next) => window.log.push(next.map((t) => t.group)),
    });
    const after = document.body.appendChild(document.createElement('button'));
    after.textContent = 'after';
    before.focus();
  });
  await expect(page.getByRole('toolbar', { name: 'Muscle map, front' }).getByRole('button')).toHaveCount(17);
  await page.keyboard.press('Tab');
  expect(await focused(page)).toBe('Neck');
  await expect(page.locator('.mm-focus-layer path')).toHaveCount(2);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  expect(await focused(page)).toBe('Shoulders');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await page.keyboard.press('Space');
  await page.keyboard.press('End');
  expect(await focused(page)).toBe('Tibialis');
  await page.keyboard.press('ArrowRight');
  expect(await focused(page)).toBe('Neck');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('button', { name: 'Shoulders' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement!.textContent)).toBe('after');
  await expect(page.locator('.mm-focus-layer')).toHaveCount(0);
  await page.keyboard.press('Shift+Tab');
  expect(await focused(page)).toBe('Tibialis');
  const log = await page.evaluate(() => window.log);
  expect(log.slice(0, 9)).toEqual([
    'enter neck undefined', 'leave neck undefined', 'enter chest undefined', 'leave chest undefined',
    'enter shoulders undefined', ['shoulders'], [], ['shoulders'], 'leave shoulders undefined',
  ]);
});

test('keys with modifiers are left to the browser, and a repeat selects once', async ({ page }) => {
  await page.evaluate(async () => {
    await window.mount({ selection: 'multiple', onSelectionChange: () => window.log.push('change') });
    window.map.getTargets()[0]!.element.focus();
  });
  await page.keyboard.press('Alt+ArrowRight');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  expect(await page.evaluate(() => window.log)).toEqual(['change']);
  expect(await focused(page)).toBe('Neck');
});

test('focus stays on the muscle through a new body and finds a neighbour when it is gone', async ({ page }) => {
  await page.evaluate(() => window.mount({ selection: 'multiple' }));
  await page.keyboard.press('Tab');
  for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight');
  expect(await focused(page)).toBe('Shoulders');
  await page.evaluate(async () => {
    window.map.update({ gender: 'female', view: 'back' });
    await window.map.ready;
  });
  expect(await focused(page)).toBe('Shoulders');
  await expect(page.locator('.mm-focus-layer')).toHaveCount(1);
  await page.evaluate(() => window.map.update({ disabledTargets: [{ group: 'shoulders' }] }));
  expect(await focused(page)).toBe('Biceps');
  await page.evaluate(() => window.map.update({ interactive: false }));
  expect(await page.evaluate(() => document.activeElement === window.map.element)).toBe(true);
});

test('labels translate groups, ids and sides, and format has the last word', async ({ page }) => {
  const names = await page.evaluate(async () => {
    const map = await window.mount({
      selection: 'multiple', view: 'back', targetBy: 'group-side',
      labels: { groups: { upper_back: 'Espalda alta' }, sides: { left: 'izquierda', right: 'derecha' } },
    });
    const known = ['upper_back', 'lower_back', 'rotator_cuff'];
    const read = () => map.getTargets().filter((t) => known.includes(t.target.group ?? t.target.id!)).map((t) => t.label);
    const sides = read();
    map.update({ targetBy: 'id', labels: { ids: { rotator_cuff: 'Manguito' }, groups: { lower_back: 'Lumbar', constructor: 'x' } } });
    const ids = read();
    map.update({ targetBy: 'group', labels: { format: (m) => (m.group === 'upper_back' ? `<${m.view}> ${m.name}` : ' ') } });
    return { sides, ids, format: read() };
  });
  expect(names).toEqual({
    sides: ['Espalda alta, izquierda', 'Espalda alta, derecha', 'Lower back, izquierda', 'Lower back, derecha'],
    ids: ['Trapezius', 'Manguito', 'Lumbar'],
    format: [expect.stringMatching(/^<back> /), 'Lower back'],
  });
});

test('the tooltip follows pointer and focus, stays inside the window and closes on Escape', async ({ page }) => {
  await page.evaluate(async () => {
    document.body.style.cssText = 'margin:0;height:3000px';
    const host = document.body.appendChild(document.createElement('div'));
    host.style.cssText = 'overflow:hidden;width:360px;transform:scale(1)';
    await window.mount({ tooltip: true, highlights: [{ group: 'chest', intensity: 40 }] }, host);
  });
  const tip = page.locator('.mm-tooltip');
  const { x, y } = await hitPoint(muscle(page, 'pectoralis'));
  await page.mouse.move(x, y);
  await expect(tip).toHaveText('Pectoralis major');
  const place = await page.evaluate(() => {
    const tip = document.querySelector('.mm-tooltip')!.getBoundingClientRect();
    const chest = document.querySelector('[data-muscle-id="pectoralis"]')!.getBoundingClientRect();
    return { above: tip.bottom <= chest.top, half: tip.left + tip.width / 2 < chest.left + chest.width / 2 };
  });
  expect(place).toEqual({ above: true, half: true });
  await page.evaluate(() => window.map.update({ tooltip: (m) => `${m.label}: ${m.intensity}` }));
  await expect(tip).toHaveText('Pectoralis major: 40');
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
  await page.mouse.move(x + 1, y);
  await expect(tip).toHaveCount(0);

  await page.mouse.move(900, 500);
  await page.keyboard.press('Tab');
  await expect(tip).toHaveText('Neck: 0');
  await expect(page.locator(':focus')).toHaveAttribute('aria-describedby', (await tip.getAttribute('id'))!);
  const box = (await tip.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  await page.evaluate(() => window.map.update({ tooltip: () => null }));
  await expect(tip).toHaveCount(0);
  await page.evaluate(() => { window.map.update({ tooltip: true }); window.map.destroy(); });
  await expect(tip).toHaveCount(0);
});

test('going straight from one map to the next leaves nothing lit behind', async ({ page }) => {
  await page.evaluate(async () => {
    document.body.style.cssText = 'margin:0;display:flex';
    const d = 'M0 0H361V541H0Z';
    for (const id of ['a', 'b']) {
      const host = document.body.appendChild(document.createElement('div'));
      await window.mount({
        width: 300, registry: [{ id, name: id, group: id, gender: 'male', view: 'front', side: null, d }],
        onMuscleEnter: () => window.log.push(`enter ${id}`), onMuscleLeave: () => window.log.push(`leave ${id}`),
      }, host);
    }
  });
  await page.mouse.move(100, 200);
  await page.mouse.move(450, 200);
  await expect(muscle(page, 'a')).toHaveCSS('opacity', '0');
  await expect(muscle(page, 'b')).toHaveCSS('opacity', '0.35');
  expect(await page.evaluate(() => window.log)).toEqual(['enter a', 'leave a', 'enter b']);
});

test('works inside a shadow root', async ({ page }) => {
  await page.evaluate(async () => {
    const root = document.body.attachShadow({ mode: 'open' });
    const host = root.appendChild(document.createElement('div'));
    await window.mount({ selection: 'multiple', crop: 'upper', tooltip: true }, host);
  });
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.evaluate(async () => { window.map.update({ gender: 'female' }); await window.map.ready; });
  expect(await page.evaluate(() => [
    window.map.getSelection(), document.body.shadowRoot!.activeElement!.getAttribute('aria-label'),
    document.body.shadowRoot!.querySelector('.mm-tooltip')!.textContent,
  ])).toEqual([[{ group: 'chest' }], 'Chest', 'Chest']);
});

test.describe('touch', () => {
  test.use({ hasTouch: true });

  test('a tap selects once, shows the tooltip and a tap outside closes it', async ({ page }) => {
    await page.evaluate(() => window.mount({
      selection: 'multiple', tooltip: true,
      onMuscleEnter: () => window.log.push('enter'), onMuscleLeave: () => window.log.push('leave'),
      onSelectionChange: (next) => window.log.push(next.length),
    }));
    const tip = page.locator('.mm-tooltip');
    const chest = await hitPoint(muscle(page, 'pectoralis'));
    const quads = await hitPoint(muscle(page, 'quadriceps'));
    await page.touchscreen.tap(chest.x, chest.y);
    await expect(tip).toHaveText('Chest');
    await page.touchscreen.tap(quads.x, quads.y);
    await expect(tip).toHaveText('Quads');
    await page.touchscreen.tap(quads.x, quads.y);
    await expect(tip).toHaveCount(0);
    await page.touchscreen.tap(chest.x, chest.y);
    await expect(tip).toHaveText('Chest');
    await page.touchscreen.tap(900, 600);
    await expect(tip).toHaveCount(0);
    expect(await page.evaluate(() => window.log)).toEqual([1, 2, 1, 0]);
    // No hover paint may stick under a finger.
    await expect(muscle(page, 'pectoralis')).toHaveAttribute('data-state', '');
  });

  test('without selection and tooltip a tap reports what it did in 0.3.0', async ({ page }) => {
    await page.evaluate(() => window.mount({
      onMuscleEnter: () => window.log.push('enter'), onMuscleLeave: () => window.log.push('leave'),
      onMuscleClick: () => window.log.push('click'),
    }));
    const { x, y } = await hitPoint(muscle(page, 'pectoralis'));
    await page.touchscreen.tap(x, y);
    expect(await page.evaluate(() => window.log)).toEqual(['enter', 'leave', 'click']);
  });
});

// Focus, its order of events and touch differ most between engines.
for (const [name, engine] of Object.entries(engines)) {
  test.describe(name, () => {
    const inBrowser = (title: string, run: (page: Page) => Promise<void>) => test(title, async ({ baseURL }) => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ baseURL, hasTouch: true, viewport: { width: 1000, height: 700 } });
        await open(page);
        await run(page);
      } finally {
        await browser.close();
      }
    });
    const names = (page: Page) => page.evaluate(() => window.log.splice(0));
    const state = (page: Page) => page.evaluate(() => {
      const root = window.map.element.getRootNode() as Document | ShadowRoot;
      return {
        focus: root.activeElement?.getAttribute('data-muscle-id') ?? null,
        ring: root.querySelector('[data-state~="focused"]')?.getAttribute('data-muscle-id') ?? null,
        tip: root.querySelector('.mm-tooltip')?.textContent ?? null,
        selected: window.map.getSelection().map((t) => t.group),
      };
    });
    const mount = (page: Page) => page.evaluate((registry) => window.mount({
      registry, width: 361, selection: 'multiple', tooltip: true,
      onMuscleEnter: (m) => { window.log.push('+' + m.id); },
      onMuscleLeave: (m) => { window.log.push('-' + m.id); },
      onMuscleClick: (m) => { window.log.push('click ' + m.id); },
    }), squares);

    inBrowser('a handler that blocks muscles as they are entered ends in order', async (page) => {
      await page.evaluate((registry) => {
        const blocked: { group: string }[] = [];
        return window.mount({
          registry, selection: 'multiple',
          onMuscleEnter: (m) => {
            window.log.push('+' + m.id);
            if (m.id === 'a') return;
            blocked.push({ group: m.group });
            window.map.update({ disabledTargets: [...blocked] });
          },
          onMuscleLeave: (m) => { window.log.push('-' + m.id); },
        });
      }, squares);
      await page.evaluate(() => window.map.getTargets()[0]!.element.focus());
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowRight');
      const log = (await names(page)) as string[];
      expect(log.slice(-6)).toEqual(['-a', '+c', '-c', '+b', '-b', '+a']);
      expect(await state(page)).toMatchObject({ focus: 'a', ring: 'a' });
    });

    inBrowser('a click takes over from the keyboard', async (page) => {
      await mount(page);
      await page.evaluate(() => window.map.getTargets()[0]!.element.focus());
      await page.keyboard.press('ArrowRight');
      expect(await state(page)).toMatchObject({ focus: 'b', ring: 'b', tip: 'B' });
      await names(page);
      await page.mouse.click(280, 70);
      await page.mouse.move(800, 600);
      await page.waitForTimeout(200);
      expect(await names(page)).toEqual(['-b', '+c', 'click c', '-c']);
      expect(await state(page)).toEqual({ focus: 'c', ring: null, tip: null, selected: ['c'] });
    });

    inBrowser('the first Enter after a click counts, even if a handler redraws the map', async (page) => {
      await mount(page);
      await page.evaluate(() => window.map.update({
        onMuscleEnter: (m) => { window.map.update({ highlights: [{ group: m.group, intensity: 50 }] }); },
      }));
      await page.mouse.click(60, 70);
      await page.mouse.move(800, 600);
      expect((await state(page)).selected).toEqual(['a']);
      await page.keyboard.press('Enter');
      expect(await state(page)).toMatchObject({ focus: 'a', ring: 'a', selected: [] });
    });

    inBrowser('leave always comes before the next enter when the body turns', async (page) => {
      await page.evaluate(() => window.mount({
        selection: 'multiple',
        onMuscleEnter: (m) => { window.log.push('+' + m.id); }, onMuscleLeave: (m) => { window.log.push('-' + m.id); },
      }));
      await page.evaluate(() => window.map.getTargets()[0]!.element.focus());
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowLeft');
      await names(page);
      await page.evaluate(async () => { window.map.update({ view: 'back' }); await window.map.ready; });
      await page.waitForTimeout(50);
      expect(await names(page)).toEqual(['-neck', '+neck_back']);
      expect(await state(page)).toMatchObject({ focus: 'neck_back', ring: 'neck_back' });
    });

    inBrowser('a tooltip goes away with the pointer, the muscle and the tap it came from', async (page) => {
      await mount(page);
      await page.mouse.move(60, 70);
      await page.mouse.move(800, 600);
      // An update while it fades out must not keep it.
      await page.evaluate(() => window.map.update({ color: 'green' }));
      await page.waitForTimeout(250);
      expect((await state(page)).tip).toBeNull();

      await page.touchscreen.tap(60, 70);
      await expect.poll(async () => (await state(page)).tip).toBe('A');
      await page.evaluate(() => window.map.update({ disabledTargets: [{ group: 'a' }] }));
      expect((await state(page)).tip).not.toBe('A');

      await page.evaluate(() => window.map.update({ disabledTargets: [] }));
      await page.touchscreen.tap(60, 70);
      await expect.poll(async () => (await state(page)).tip).toBe('A');
      await page.keyboard.press('ArrowRight');
      expect(await state(page)).toMatchObject({ ring: 'b', tip: 'B' });
    });

    inBrowser('a tooltip comes back on every visit, and after Escape on the next one', async (page) => {
      await mount(page);
      const visit = async () => {
        await page.mouse.move(60, 70);
        const text = (await state(page)).tip;
        await page.mouse.move(800, 600);
        await page.waitForTimeout(180);
        return [text, (await state(page)).tip];
      };
      expect([await visit(), await visit()]).toEqual([['A', null], ['A', null]]);
      await page.mouse.move(60, 70);
      await page.keyboard.press('Escape');
      await page.mouse.move(62, 72);
      expect((await state(page)).tip).toBeNull();
      await page.mouse.move(800, 600);
      expect(await visit()).toEqual(['A', null]);
    });

    inBrowser('a second tap closes the tooltip inside a closed shadow root', async (page) => {
      await page.evaluate((registry) => {
        const host = document.body.appendChild(document.createElement('div'));
        const inner = host.attachShadow({ mode: 'closed' }).appendChild(document.createElement('div'));
        return window.mount({ registry, width: 361, selection: 'multiple', tooltip: true }, inner);
      }, squares);
      const tip = async () => (await state(page)).tip;
      await page.touchscreen.tap(60, 70);
      await expect.poll(tip).toBe('A');
      await page.touchscreen.tap(60, 70);
      await expect.poll(tip).toBeNull();
      await page.touchscreen.tap(60, 70);
      await expect.poll(tip).toBe('A');
      await page.touchscreen.tap(700, 600);
      await expect.poll(tip).toBeNull();
    });
  });
}

test('the tooltip points at the arm under the pointer, whatever the other one carries', async ({ page }) => {
  await page.evaluate(() => window.mount({ tooltip: true, highlights: [{ group: 'biceps', side: 'left', intensity: 80 }] }));
  const { x, y } = await hitPoint(muscle(page, 'biceps', 'right'));
  await page.mouse.move(x, y);
  const center = async () => {
    const box = (await page.locator('.mm-tooltip').boundingBox())!;
    return box.x + box.width / 2;
  };
  expect(Math.abs(await center() - x)).toBeLessThan(25);
  const other = await hitPoint(muscle(page, 'biceps', 'left'));
  await page.mouse.move(other.x, other.y);
  expect(Math.abs(await center() - other.x)).toBeLessThan(25);
});
