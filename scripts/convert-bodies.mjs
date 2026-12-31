// npm run convert:bodies [-- male-front-ecto female-back-endo ...]
import sharp from 'sharp';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { assetDir, readBodies, root, themes } from './bodies.mjs';

const masters = join(root, 'assets-src');
const files = readdirSync(masters);
const requested = process.argv.slice(2);
const bodies = readBodies();
for (const name of requested) {
  if (!bodies.some((body) => body.name === name)) throw new Error(`Unknown body: ${name}`);
}
mkdirSync(assetDir, { recursive: true });

let total = 0;
let count = 0;
for (const body of bodies) {
  if (requested.length && !requested.includes(body.name)) continue;
  let found = false;
  for (const theme of themes) {
    // The eight 0.2.0 masters retain their original numbered filenames.
    const stem = `${body.name}-${theme}`;
    const old = `_${body.gender}_${body.view}_${theme === 'light' ? 'white' : theme}_transparent`;
    const file = body.suffix ? stem + '.png' : files.find((f) => f.slice(2).startsWith(old));
    if (!file || !existsSync(join(masters, file))) {
      if (body.ready) throw new Error(`Missing master for ${stem}`);
      continue;
    }

    const image = sharp(join(masters, file));
    const { width, height, hasAlpha } = await image.metadata();
    if (width !== 1365 || height !== 2048 || !hasAlpha) {
      throw new Error(`${file}: expected a transparent 1365x2048 master`);
    }
    const info = await image.webp({ quality: 88, alphaQuality: 100, effort: 6 })
      .toFile(join(assetDir, stem + '.webp'));
    found = true;
    total += info.size;
    count++;
    console.log(`${stem}.webp  ${Math.round(info.size / 1024)} KiB  ${width}x${height}`);
  }
  if (!found && requested.length) throw new Error(`No masters for ${body.name} in assets-src/`);
}
console.log(`Total: ${count} images, ${(total / 1024 / 1024).toFixed(2)} MiB`);
