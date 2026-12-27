<script lang="ts">
  import { getContext, setContext, type Component } from 'svelte';
  import { FRAMES } from './unsaved';

  // One page of a stack, which tells what it holds which frames it is inside of.
  interface Props {
    id: string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    component: Component<any>;
    props?: Record<string, unknown>;
  }

  let { id, component: Page, props = {} }: Props = $props();

  // A frame keeps its id for life
  // svelte-ignore state_referenced_locally
  setContext(FRAMES, [...(getContext<string[]>(FRAMES) ?? []), id]);
</script>

<Page {...props} />
