import { expect, test } from '@playwright/test';
import type { MuscleDefinition } from '../src';
import { bodies, hitPoint, read } from './bodies';

for (const app of ['core', 'react', 'vue', 'svelte', 'web-component']) {
  for (const gender of ['female', 'male']) {
    test(`${app}: switch ${gender} builds, views and themes`, async ({ page }) => {
      if (app === 'core') test.slow();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`/${app}.html`);
      const svg = page.locator('svg');
      await expect(svg).toHaveCount(1);
      const original = await svg.elementHandle();
      const offered = page.locator('#body option');
      await expect(offered).toHaveCount(bodies.length);
      const available = bodies.filter((body) => body.gender === gender);
      expect(available.some(({ build }) => build === 'mesomorph')).toBe(true);

      // Exercise every combination on one mounted map, including the switch
      // back to the original build after the new masks have loaded.
      for (const view of ['back', 'front']) {
        for (const theme of ['light', 'dark']) {
          for (const { name, build } of available) {
            await test.step(`${build} / ${view} / ${theme}`, async () => {
              await page.locator('#body').selectOption(`${gender}-${build}`);
              const file = `${gender}-${view}${name.slice(gender.length)}-${theme}`;
              const image = svg.locator('image');
              await expect(image).toHaveAttribute('href', new RegExp(`/${file}\\.webp$`));
              await image.evaluate((img: SVGImageElement & { decode(): Promise<void> }) => img.decode());
              const masks = read<MuscleDefinition[]>(`${name}/${view}.json`);
              const paths = svg.locator('[data-muscle-id]');
              await expect(paths).toHaveCount(masks.length);
              expect(await paths.evaluateAll((els) => Object.fromEntries(els.map((el) => [
                el.getAttribute('data-muscle-id'), el.getAttribute('d'),
              ])))).toEqual(Object.fromEntries(masks.map(({ id, d }) => [id, d])));

              // Core checks every muscle. Wrappers also exercise event forwarding
              // and the return to a persistent highlight on pointer leave.
              const focus = view === 'back' ? 'glutes' : 'quads';
              const targets = app === 'core' ? masks : masks.filter((m) => m.group === focus);
              expect(targets.length).toBeGreaterThan(0);
              for (const { id, group, name } of targets) {
                const mask = svg.locator(`[data-muscle-id="${id}"]`);
                const { x, y } = await hitPoint(mask);
                const event = JSON.stringify({ id, group, name });
                await page.mouse.move(x, y);
                await expect(page.locator('#hover')).toHaveText(event);
                await expect(mask).toHaveCSS('mix-blend-mode', 'multiply');
                await expect(mask).toHaveCSS('opacity', '0.85');
                await page.mouse.click(x, y);
                await expect(page.locator('#out')).toHaveText(event);
                await page.mouse.move(0, 0);
                await expect(page.locator('#hover')).toBeEmpty();
                const highlighted = group === 'quads' || group === 'glutes';
                await expect(mask).toHaveCSS('opacity', highlighted ? '0.5' : '0');
              }
            });
          }
          await page.locator('#theme').click();
        }
        await page.locator('#toggle').click();
      }
      expect(await original.evaluate((el) => el.isConnected)).toBe(true);
      expect(errors).toEqual([]);
    });
  }
}
