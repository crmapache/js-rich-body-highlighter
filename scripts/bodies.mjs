import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const assetDir = join(root, 'src/assets/bodies');
export const themes = ['light', 'dark'];
const sourceDir = join(root, 'src/bodies');
const genders = ['male', 'female'];
const builds = ['ectomorph', 'mesomorph', 'endomorph'];

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

// A folder describes a person. Keep the public axes separate from the short
// filenames, so another attribute can be added without renaming any assets.
export function readBodies() {
  const people = readdirSync(sourceDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name: folder }) => {
      const file = join(sourceDir, folder, 'body.json');
      const { gender, build, ready } = readJson(file);
      if (!genders.includes(gender) || !builds.includes(build) || typeof ready !== 'boolean') {
        throw new Error(`Invalid gender, build or ready flag in ${file}`);
      }
      const suffix = build === 'mesomorph' ? '' : '-' + build.slice(0, 4);
      if (folder !== gender + suffix) throw new Error(`Expected folder ${gender + suffix} for ${file}`);
      return { folder, gender, build, ready, suffix };
    })
    .sort((a, b) => genders.indexOf(a.gender) - genders.indexOf(b.gender) ||
      builds.indexOf(a.build) - builds.indexOf(b.build));

  return people.flatMap((person) => ['front', 'back'].map((view) => ({
    ...person, view,
    name: `${person.gender}-${view}${person.suffix}`,
    masks: join(sourceDir, person.folder, view + '.json'),
  })));
}

export function readMasks(body) {
  if (!existsSync(body.masks) && !body.ready) return [];
  const masks = readJson(body.masks);
  if (!Array.isArray(masks)) throw new Error(`Expected a mask array in ${body.masks}`);
  const seen = new Set();
  for (const m of masks) {
    if (m.gender !== body.gender || m.view !== body.view || !m.id || seen.has(m.id) ||
        !m.name || !m.group || !/^[Mm]/.test(m.d) || !/[zZ]$/.test(m.d)) {
      throw new Error(`Invalid or duplicate mask "${m.id}" in ${body.masks}`);
    }
    seen.add(m.id);
  }
  if (body.ready) {
    const reference = readJson(join(sourceDir, body.gender, body.view + '.json'));
    const missing = reference.filter((r) =>
      !masks.some((m) => m.id === r.id && m.group === r.group));
    if (!masks.length || missing.length || masks.length !== reference.length) {
      throw new Error(`Mismatched masks in ${body.masks}. Missing ids or groups: ${missing.map(m => m.id)}`);
    }
  }
  return masks;
}
