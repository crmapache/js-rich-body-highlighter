import { createApp, h, ref } from 'vue';
import { MuscleMap } from 'js-rich-body-highlighter/vue';
import { controls, initial, options } from './fixture';

const selection = ref(initial);
controls((next) => { selection.value = next; });
createApp({
  setup() {
    return () => h(MuscleMap, { ...options, ...selection.value });
  },
}).mount('#app');
