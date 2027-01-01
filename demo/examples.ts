import type { MapOptions } from 'js-rich-body-highlighter/lazy';
import { byId, choices, copyButton } from './ui';

const tips = {
  JavaScript: 'Add <div id="map"></div> to your HTML. Run this module once the element is on the page.',
  React: 'Save this as App.jsx in a React project.',
  Vue: 'Use this in a Vue 3 single-file component.',
  Svelte: 'Paste this into a .svelte file. The action updates the map when the options change.',
  'Web Component': 'Add <muscle-map></muscle-map> to your HTML. Run this module after the element.',
  Angular: 'Import AppMap into a standalone component and place <app-map></app-map> in its template.',
};
type Framework = keyof typeof tips;

function format(value: unknown, indent = ''): string {
  const next = indent + '  ';
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    return '[\n' + value.map(item => next + format(item, next)).join(',\n') + '\n' + indent + ']';
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).map(([key, item]) => key + ': ' + format(item, next));
    if (entries.join(', ').length <= 62) return '{ ' + entries.join(', ') + ' }';
    return '{\n' + next + entries.join(',\n' + next) + '\n' + indent + '}';
  }
  return typeof value === 'string' ? "'" + value + "'" : String(value);
}

function example(framework: Framework, options: MapOptions): string {
  const code = format(options);
  const nested = code.replaceAll('\n', '\n  ');
  const component = "import 'js-rich-body-highlighter/web-component';";
  switch (framework) {
    case 'JavaScript':
      return `import { MuscleMap } from 'js-rich-body-highlighter/lazy';

const host = document.querySelector('#map');
const map = new MuscleMap(host, ${code});`;
    case 'React':
      return `import { MuscleMap } from 'js-rich-body-highlighter/react';

const options = ${code};

export default function App() {
  return <MuscleMap {...options} />;
}`;
    case 'Vue':
      return `<script setup lang="ts">
import { MuscleMap, type MapOptions } from 'js-rich-body-highlighter/vue';

const options: MapOptions = ${code};
</script>

<template>
  <MuscleMap v-bind="options" />
</template>`;
    case 'Svelte':
      return `<script lang="ts">
  import { muscleMap, type MapOptions } from 'js-rich-body-highlighter/svelte';
  const options: MapOptions = ${nested};
</script>

<div use:muscleMap={options}></div>`;
    case 'Web Component':
      return `${component}

const el = document.querySelector('muscle-map');
Object.assign(el, ${code});`;
    case 'Angular':
      return `import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
${component}

@Component({
  selector: 'app-map',
  standalone: true,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: \`<muscle-map
${Object.keys(options)
  .map(key => `    [${key}]="options.${key}"`)
  .join('\n')}
  ></muscle-map>\`
})
export class AppMap {
  options = ${nested};
}`;
  }
}

export function setupExamples(getOptions: () => MapOptions) {
  let framework: Framework = 'JavaScript';
  const mark = choices(
    'tabs',
    Object.keys(tips) as Framework[],
    value => {
      framework = value;
      render();
    },
    name => name,
  );
  copyButton('copy-command', 'command');
  copyButton('copy', 'code');

  function render() {
    mark(framework);
    byId('description').textContent = tips[framework];
    const code = example(framework, getOptions());
    const tokens = code.split(
      /('[^'\n]*'|"[^"\n]*"|\b(?:import|export|from|function|return|const|new|class|default|type|true)\b|\b\d+(?:\.\d+)?\b)/g,
    );
    byId('code').replaceChildren(
      ...tokens.map((token, i) => {
        if (i % 2 === 0) return token;
        const span = document.createElement('span');
        span.className = /^['"]/.test(token) ? 'str' : /^\d/.test(token) ? 'num' : 'kw';
        span.textContent = token;
        return span;
      }),
    );
  }
  return render;
}
