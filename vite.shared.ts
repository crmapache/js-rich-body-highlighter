import { fileURLToPath } from 'node:url';

const resolvePath = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/**
 * Alias the public package name to src, so the playground and the demo both
 * dogfood exactly what consumers import (and pick up changes instantly).
 */
export const libraryAlias = {
  'js-rich-body-highlighter/lazy': resolvePath('./src/lazy.ts'),
  'js-rich-body-highlighter/react': resolvePath('./src/react/index.tsx'),
  'js-rich-body-highlighter/vue': resolvePath('./src/vue/index.ts'),
  'js-rich-body-highlighter/svelte': resolvePath('./src/svelte/index.ts'),
  'js-rich-body-highlighter/web-component/define': resolvePath('./src/web-component/define.ts'),
  'js-rich-body-highlighter/web-component': resolvePath('./src/web-component/index.ts'),
  'js-rich-body-highlighter': resolvePath('./src/index.ts'),
};
