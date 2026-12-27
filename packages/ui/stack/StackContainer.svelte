<script lang="ts">
  import { beforeNavigate } from '$app/navigation';
  import { getContext, setContext, untrack } from 'svelte';
  import { stack as globalStack } from './stack.svelte';
  import type { StackInstance } from './stack.svelte';
  import StackFrame from './StackFrame.svelte';
  import { mayLeave } from './unsaved';
  import { fly } from 'svelte/transition';

  interface Props {
    stack?: StackInstance;
    onExit?: () => void;
    /** False behind another tab: Back is then for the one in front. */
    active?: boolean;
    /** Going back from the first page closes what holds this stack (a tab). */
    closable?: boolean;
  }

  let { stack = globalStack, onExit, active = true, closable = false }: Props = $props();

  // The stack instance is stable (never replaced, only its internal state changes).
  // untrack: tell Svelte we intentionally capture the initial prop value here.
  setContext('kb:stack', untrack(() => stack));

  setContext('kb:closable', untrack(() => closable));

  // Seen on the screen: a stack nested in a page is as much as its page is.
  const outer = getContext<(() => boolean) | undefined>('kb:shown');
  const shown = () => active && (outer?.() ?? true);
  setContext('kb:shown', shown);

  // Pop on browser Back whenever the stack has pages; let SvelteKit navigate when empty.
  beforeNavigate(({ type, cancel }) => {
    if (type === 'popstate' && shown() && stack.length > 0) {
      cancel();
      const top = $stack[$stack.length - 1].id;
      void mayLeave([top]).then((yes) => {
        if (yes && $stack[$stack.length - 1]?.id === top) stack.pop();
      });
    }
  });

  // Fire onExit when the stack empties.
  $effect(() => {
    if ($stack.length === 0) onExit?.();
  });
</script>

<div class="stack-container">
  {#each $stack as page, i (page.id)}
    <div
      class="stack-page"
      class:covered={i < $stack.length - 1}
      transition:fly={{ x: 300, duration: 200 }}
    >
      <StackFrame id={page.id} component={page.component} props={page.props} />
    </div>
  {/each}
</div>

<style>
  .stack-container {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }

  .stack-page {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: var(--kb-bg);
  }

  /* A page under the top one keeps its layout, so its lists come back where
     they were scrolled (display: none would reset them). Invisible, it is
     neither clicked nor reached with the keyboard. Not `.hidden`: Tailwind's
     utility of that name is display: none. */
  .covered {
    visibility: hidden;
  }
</style>
