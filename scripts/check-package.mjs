// Look at dist/ the way a server and a bundler do. Runs before publishing.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { createSSRApp, h } from 'vue';
import { renderToString as renderVue } from 'vue/server-renderer';
import { root } from './bodies.mjs';

const { exports, name } = JSON.parse(readFileSync(root + 'package.json', 'utf8'));
const entries = {};
for (const path of Object.keys(exports).filter((path) => path !== './package.json')) {
  // Importing must not touch the DOM. That is what broke /web-component in 0.3.0.
  entries[path] = await import(name + path.slice(1));
  readFileSync(root + exports[path].types);
}

assert.equal(entries['.'].createColorScale(['#000000', '#ffffff'])(50), '#808080');
assert.equal(entries['.'].MUSCLES.length, 66);
assert.equal('MUSCLES' in entries['./lazy'], false);
assert.throws(() => new entries['.'].MuscleMap(null), /container/);
assert.equal(renderToString(createElement(entries['./react'].MuscleMap, { className: 'map', view: 'both' })), '<div class="map"></div>');
assert.equal(
  await renderVue(createSSRApp({ render: () => h(entries['./vue'].MuscleMap, { className: 'map' }) })),
  '<div class="map"></div>',
);
// Next.js refuses hooks in a module that does not say this first.
assert.match(readFileSync(root + exports['./react'].import, 'utf8'), /^'use client';/);
entries['./web-component/define'].defineMuscleMapElement();

console.log(`${Object.keys(entries).length} entry points work without a browser`);
