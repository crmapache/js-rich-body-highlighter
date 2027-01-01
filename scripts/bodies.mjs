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

const midline = 1365 * (25.4 / 96) / 2;
// The glutes touch on the midline, so a traced half can lean over it by a hair:
// 0.1 viewBox units is a third of a pixel of the source image.
const overlap = 0.1;

/**
 * Where the second half of a paired outline starts.
 * Anything unexpected stops the build, so a new body cannot ship with a left
 * arm that lights up on the right.
 */
export function splitMask(mask) {
  const parts = [...mask.d.matchAll(/M[^M]*/g)];
  const sides = parts.map(({ 0: part }) => {
    const [min, max] = extentX(part, mask.id);
    if (max <= midline + overlap) return 'first';
    if (min >= midline - overlap) return 'second';
    throw new Error(`Mask "${mask.id}" crosses the midline: x ${min.toFixed(2)} to ${max.toFixed(2)}`);
  });
  const at = sides.indexOf('second');
  const ordered = at > 0 && sides.every((side, i) => side === (i < at ? 'first' : 'second'));
  if (!ordered || at * 2 !== sides.length) {
    throw new Error(`Mask "${mask.id}" needs as many outlines on the left as on the right, left ones first`);
  }
  return parts[at].index;
}

/** Exact horizontal extent of a traced outline. The tracer writes M, c and z only. */
function extentX(part, id) {
  const commands = part.match(/[a-zA-Z][^a-zA-Z]*/g);
  let x = 0;
  let min = Infinity;
  let max = -Infinity;
  const add = (value) => {
    min = Math.min(min, value);
    max = Math.max(max, value);
  };
  for (const command of commands) {
    const n = (command.slice(1).match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    if (command[0] === 'M' && n.length === 2) {
      add(x = n[0]);
    } else if (command[0] === 'c' && n.length % 6 === 0) {
      for (let i = 0; i < n.length; i += 6) {
        const [a, b, c, d] = [x, x + n[i], x + n[i + 2], x + n[i + 4]];
        const at = (t) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d;
        // Roots of the derivative are where the curve turns back.
        const [qa, qb, qc] = [d - 3 * c + 3 * b - a, 2 * (c - 2 * b + a), b - a];
        const roots = Math.abs(qa) < 1e-9 ? [-qc / qb]
          : [1, -1].map((sign) => (-qb + sign * Math.sqrt(qb * qb - 4 * qa * qc)) / (2 * qa));
        for (const t of roots) if (t > 0 && t < 1) add(at(t));
        add(x = d);
      }
    } else if (!/^z\s*$/.test(command)) {
      throw new Error(`Mask "${id}" has an unexpected path command: ${command.slice(0, 20)}`);
    }
  }
  return [min, max];
}
