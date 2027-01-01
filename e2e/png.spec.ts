import { expect, test, type Page } from '@playwright/test';
import sharp from 'sharp';
import type { MapOptions, PngOptions } from '../src/lazy';
import { engines, open, squares } from './map';

async function exported(page: Page, options: PngOptions = {}): Promise<Buffer> {
  const base64 = await page.evaluate(async (options) => {
    const blob = await window.map.exportPng(options);
    if (blob.type !== 'image/png') throw new Error(blob.type);
    return new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve((reader.result as string).split(',')[1]!);
      reader.readAsDataURL(blob);
    });
  }, options);
  return Buffer.from(base64, 'base64');
}

/** Share of color values that are visibly off, and the largest average drift of a channel. */
async function compare(a: Buffer, b: Buffer) {
  const [one, two] = await Promise.all([a, b].map((png) => sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
  expect([two!.info.width, two!.info.height]).toEqual([one!.info.width, one!.info.height]);
  let off = 0;
  const drift = [0, 0, 0];
  for (let i = 0; i < one!.data.length; i++) {
    const delta = two!.data[i]! - one!.data[i]!;
    if (Math.abs(delta) > 24) off++;
    drift[i % 3]! += delta;
  }
  return { off: off / one!.data.length, drift: Math.max(...drift.map((d) => Math.abs(d) / (one!.data.length / 3))) };
}

const highlights = [
  { group: 'chest', intensity: 90 }, { group: 'quads', intensity: 60 }, { group: 'lats', intensity: 75 },
  { group: 'shoulders', side: 'left' as const, intensity: 100 }, { group: 'glutes', intensity: 40, color: 'var(--mine)' },
];
const cases: Record<string, MapOptions> = {
  'one light view': { highlights },
  'both dark views, cropped, with sides, a scale and a selection': {
    view: 'both', theme: 'dark', crop: 'body', highlights, colorScale: ['#ffe08a', '#f8961e', '#d00000cc'],
    selection: 'multiple', defaultSelected: [{ group: 'chest' }, { group: 'hamstrings' }], outline: 'rgb(0 0 0 / .4)',
  },
  'another blend mode on a close-up': { blendMode: 'screen', highlights, crop: [{ group: 'chest' }] },
};

for (const [name, engine] of Object.entries(engines)) {
  test(`${name}: the png looks like the screen`, async ({ baseURL }, testInfo) => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ baseURL, viewport: { width: 1000, height: 1100 } });
      for (const [title, options] of Object.entries(cases)) {
        await test.step(title, async () => {
          const background = options.theme === 'dark' ? '#15171c' : '#ffffff';
          await open(page);
          const width = options.view === 'both' ? 720 : 500;
          await page.evaluate(async ([options, width, background]) => {
            document.body.style.cssText = `margin:0;background:${background};--mine:#7c3aed`;
            await window.mount({ ...options, width });
          }, [options, width, background] as const);
          // The svg can end on a fraction of a pixel, the image cannot. Both
          // start at the same corner, so compare what they share.
          const png = await exported(page, { width, background });
          const { height } = await sharp(png).metadata();
          const screen = await page.screenshot({ clip: { x: 0, y: 0, width, height: height! } });
          await testInfo.attach(`${title}, screen`, { body: screen, contentType: 'image/png' });
          await testInfo.attach(`${title}, png`, { body: png, contentType: 'image/png' });
          const { off, drift } = await compare(screen, png);
          expect(off, 'values that differ visibly').toBeLessThan(0.01);
          expect(drift, 'average shift of a channel').toBeLessThan(1);
          // What is under the pointer right now is not a part of the picture.
          await page.mouse.move(width / 4 - 20, 200);
          expect((await exported(page, { width, background })).equals(png)).toBe(true);
        });
      }
    } finally {
      await browser.close();
    }
  });
}

test.describe('in one browser', () => {
  test.beforeEach(({ page }) => open(page));

  test('sizes, transparency and the selection follow the options', async ({ page }) => {
    await page.evaluate(() => window.mount({ selection: 'multiple', defaultSelected: [{ group: 'abs' }], selectedColor: '#0000ff' }));
    const natural = await sharp(await exported(page)).metadata();
    expect([natural.width, natural.height, natural.hasAlpha]).toEqual([1365, 2048, true]);
    const pixel = async (options: PngOptions, x: number, y: number) =>
      [...await sharp(await exported(page, options)).ensureAlpha().extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer()];
    expect((await pixel({}, 2, 2))[3]).toBe(0);
    expect(await pixel({ background: '#123456' }, 2, 2)).toEqual([0x12, 0x34, 0x56, 255]);
    const [r, , b] = await pixel({}, 640, 700);
    expect(r! < 20 && b! > 100).toBe(true);
    const [r2, , b2] = await pixel({ includeSelection: false }, 640, 700);
    expect(Math.abs(r2! - b2!)).toBeLessThan(20);
  });

  test('takes the picture when asked, and gives up when the body it waits for is replaced', async ({ page }) => {
    let release!: () => void;
    const slow = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/female-front-light.webp', async (route) => { await slow; await route.continue(); });
    const names = await page.evaluate(async () => {
      const attempt = (options?: object) => window.map.exportPng(options).then(() => 'ok', (error: Error) => `${error.name}: ${error.message}`);
      const map = await window.mount({ highlights: [{ group: 'abs', intensity: 50, color: 'url(#paint)' }] });
      const refused = [await attempt(), await attempt({ width: 0 }), await attempt({ width: 9000 }), await attempt({ background: 'nope' })];
      map.update({ highlights: [], blendMode: 'plus-darker' });
      refused.push(await attempt());
      map.update({ blendMode: undefined });
      const before = attempt();
      map.update({ gender: 'female' });
      const waiting = attempt();
      // The slow image never has to arrive for these to settle.
      map.update({ gender: 'male' });
      const replaced = await waiting;
      map.update({ bodySrc: 'data:image/png;base64,AA==' });
      const failing = await attempt();
      map.update({ bodySrc: undefined, gender: 'female' });
      const last = attempt();
      map.destroy();
      return { refused, before: await before, replaced, failing, destroyed: await last };
    });
    release();
    expect(names).toEqual({
      refused: [
        expect.stringContaining('url('), expect.stringContaining('RangeError'), expect.stringContaining('too large'),
        expect.stringContaining('not a color'), expect.stringContaining('plus-darker'),
      ],
      before: 'ok',
      replaced: expect.stringContaining('AbortError'),
      failing: expect.stringContaining('EncodingError'),
      destroyed: expect.stringContaining('AbortError'),
    });
  });

  test('colors mean the same as on the page, style sheets and variables included', async ({ page }) => {
    await page.evaluate((registry) => {
      document.head.insertAdjacentHTML('beforeend', `<style>
        .mm-muscle-layer > [data-muscle-id="a"]:first-child { --load: rgb(0, 255, 0); }
        body { --bg: #fe9b01; }
        [data-muscle-id="c"] { animation: 1s infinite alternate pulse; }
        @keyframes pulse { from { opacity: 0; } }
      </style>`);
      const blank = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="1365" height="2048"/>';
      return window.mount({
        registry, bodySrc: blank, blendMode: 'normal',
        highlights: [
          { group: 'a', intensity: 100, color: 'var(--load, #ff0000)' }, { group: 'b', intensity: 100, color: '#145aec' },
          { group: 'c', intensity: 100, color: 'none' },
        ],
      });
    }, squares);
    const png = sharp(await exported(page, { width: 361, background: 'var(--bg)' })).removeAlpha();
    const at = async (x: number) => [...await png.clone().extract({ left: x, top: 70, width: 1, height: 1 }).raw().toBuffer()];
    expect([await at(60), await at(170), await at(280)]).toEqual([[0, 255, 0], [20, 90, 236], [254, 155, 1]]);
  });

  test('the png code loads on first use only', async ({ page }) => {
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.evaluate(() => window.mount());
    expect(requests.some((url) => url.includes('/core/png'))).toBe(false);
    await exported(page, { width: 100 });
    expect(requests.some((url) => url.includes('/core/png'))).toBe(true);
  });
});
