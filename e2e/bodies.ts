import { readFileSync, readdirSync } from 'node:fs';
import type { Locator } from '@playwright/test';
import type { BodyBuild, Gender } from '../src';

const root = new URL('../src/bodies/', import.meta.url);

export function read<T>(path: string): T {
  return JSON.parse(readFileSync(new URL(path, root), 'utf8'));
}

type Body = { gender: Gender; build: BodyBuild; ready: boolean };
export const bodies = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map(({ name }) => ({ name, ...read<Body>(`${name}/body.json`) }))
  .filter(({ ready }) => ready);

// The bounding box center is often in the gap between the two halves of a
// muscle. Hit-test inside the actual rendered path before sending mouse input.
export function hitPoint(mask: Locator) {
  return mask.evaluate((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    for (const inset of [2, 0]) {
      for (let y = Math.ceil(top); y < bottom; y += 1 + inset) {
        for (let x = Math.ceil(left); x < right; x += 1 + inset) {
          if (document.elementFromPoint(x, y) !== el) continue;
          if (document.elementFromPoint(x + inset, y + inset) !== el) continue;
          if (document.elementFromPoint(x - inset, y - inset) !== el) continue;
          return { x, y };
        }
      }
    }
    throw new Error(`No clickable point on ${el.getAttribute('data-muscle-id')}`);
  });
}
