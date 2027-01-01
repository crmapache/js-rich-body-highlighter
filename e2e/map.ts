import { resolve } from 'node:path';
import { chromium, firefox, webkit, type Page } from '@playwright/test';
import type { MapOptions, MuscleMap } from '../src/lazy';

export const lazy = '/@fs/' + resolve('src/lazy.ts');

declare global {
  interface Window {
    api: typeof import('../src/lazy');
    map: MuscleMap;
    maps: MuscleMap[];
    /** Everything handlers reported, in order. */
    log: unknown[];
    mount: (options?: MapOptions, host?: HTMLElement) => Promise<MuscleMap>;
  }
}

export const engines = { chromium, firefox, webkit };

/** Three overlapping-free squares next to each other: simple targets a, b and c. */
export const squares = (['a', 'b', 'c'] as const).map((id, i) => ({
  id, name: id.toUpperCase(), group: id, gender: 'male' as const, view: 'front' as const, side: null,
  d: `M${10 + i * 110} 20H${110 + i * 110}V120H${10 + i * 110}Z`,
}));

/** An empty page with the package loaded and a `mount` helper on `window`. */
export async function open(page: Page): Promise<void> {
  await page.goto('/test.html');
  await page.evaluate(async (url) => {
    window.api = await import(url);
    window.log = [];
    window.maps = [];
    window.mount = async (options = {}, host = document.body) => {
      const map = new window.api.MuscleMap(host, { width: 360, ...options });
      window.maps.push(map);
      window.map = map;
      await map.ready;
      return map;
    };
  }, lazy);
}

export const muscle = (page: Page, id: string, side?: string) =>
  page.locator(`[data-muscle-id="${id}"]${side ? `[data-side="${side}"]` : ''}`);
