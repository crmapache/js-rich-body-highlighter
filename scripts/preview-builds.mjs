// Capture the same WebP images and blended masks a consumer sees.
// Keep the README usable from npm, where an interactive SVG cannot run.
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { root } from './bodies.mjs';
import './catalog.mjs';

const server = await createServer({
  root, configFile: false, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1.5 });
  await page.goto(new URL('/e2e/test.html', server.resolvedUrls.local[0]).href);
  await page.addStyleTag({ content: `
    main { display: inline-flex; gap: 12px; padding: 18px; background: #f3f5fa; }
    section { display: flex; gap: 12px; justify-content: center; }
    main.rows { flex-direction: column; }
    article {
      width: 244px; text-align: center; padding: 20px 4px 12px; border-radius: 12px;
      background: linear-gradient(white, #fafbfe); border: 1px solid #dfe3ec;
      color: #161a22; font: 600 21px Arial, sans-serif; text-transform: capitalize;
    }
    small { display: block; color: #5a6473; font: 15px/1.6 Arial, sans-serif; margin-bottom: 6px; }
  ` });
  await page.evaluate(async () => {
    const { MuscleMap, availableBuilds } = await import('/src/lazy.ts');
    const chart = document.body.appendChild(document.createElement('main'));
    const renders = [];
    for (const gender of ['male', 'female']) {
      const row = chart.appendChild(document.createElement('section'));
      for (const build of availableBuilds(gender)) {
        const card = row.appendChild(document.createElement('article'));
        card.textContent = build;
        card.appendChild(document.createElement('small')).textContent = gender;
        const map = new MuscleMap(card, {
          gender, build, highlights: [
            { group: 'chest', intensity: 68 },
            { group: 'shoulders', intensity: 45 },
            { group: 'quads', intensity: 68 },
            { group: 'abs', intensity: 38 },
          ],
        });
        renders.push(map.ready);
      }
    }
    if (renders.length > 3) chart.classList.add('rows');
    await Promise.all(renders);
  });
  await page.locator('main').screenshot({ path: 'docs/builds.png' });

  await page.evaluate(async () => {
    const { MuscleMap, MUSCLE_GROUPS } = await import('/src/lazy.ts');
    document.querySelector('main').remove();
    const chart = document.body.appendChild(document.createElement('main'));
    const load = Object.fromEntries(MUSCLE_GROUPS.map((group, i) => [group, (i * 37) % 90 + 10]));
    const week = MUSCLE_GROUPS.map((group) => ({ group, intensity: load[group] }));
    const colorScale = ['#ffe08a', '#f8961e', '#d00000'];
    const cards = [
      ['Color scale', { highlights: week, colorScale }],
      ['Left and right', {
        targetBy: 'group-side', highlights: [
          { group: 'shoulders', side: 'left', intensity: 90 },
          { group: 'shoulders', side: 'right', intensity: 70, color: '#2f6fed' },
          { group: 'quads', side: 'right', intensity: 80, color: '#f8961e' },
          { group: 'hamstrings', side: 'right', intensity: 80, color: '#f8961e' },
        ],
      }],
      ['Selection', {
        theme: 'dark', highlights: week, colorScale, selection: 'multiple',
        defaultSelected: [{ group: 'chest' }, { group: 'lats' }, { group: 'glutes' }],
      }],
    ];
    const renders = cards.map(([title, options]) => {
      const card = chart.appendChild(document.createElement('article'));
      card.textContent = title;
      const host = card.appendChild(document.createElement('div'));
      host.style.marginTop = '10px';
      if (options.theme === 'dark') card.style.cssText = 'background:#15171c;color:#eef1f6;border-color:#15171c';
      return new MuscleMap(host, { view: 'both', crop: 'body', height: 300, ...options }).ready;
    });
    for (const card of chart.children) Object.assign(card.style, { width: '330px', textTransform: 'none' });
    await Promise.all(renders);
  });
  await page.locator('main').screenshot({ path: 'docs/options.png' });
} finally {
  await browser?.close();
  await server.close();
}
