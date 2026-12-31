<script>
  import { onMount } from 'svelte';
  import { muscleMap } from 'js-rich-body-highlighter/svelte';
  import { controls, initial, options } from './fixture';

  let selection = initial;
  onMount(() => controls((next) => { selection = next; }));
</script>

<div use:muscleMap={{ ...options, ...selection }}></div>
