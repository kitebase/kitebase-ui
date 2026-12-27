<script lang="ts">
  import { getContext } from 'svelte';
  import { _ } from '../../i18n';
  import { authStore } from '../../auth/store.svelte';
  import { iconOf } from '../../auth/host';
  import { layout } from '../layout.svelte';
  import { goHome } from '../home.svelte';
  import { stack as globalStack, type StackInstance } from '../../stack/stack.svelte';

  // The app's mark (`client.icon`, `client.icon_dark` on the dark palette), drawn at the header's height with its own
  // proportions: a wide logo stays wide. Without one, a plain framework mark,
  // never a brand. Whatever it shows, it leads home: clearing the stack
  // uncovers the menu's home page. An <img>, so an SVG's scripts never run.
  const icon = $derived(iconOf(authStore.client, layout.dark));
  const stack = getContext<StackInstance>('kb:stack') ?? globalStack;
</script>

<button type="button" class="kb-logo" class:kb-logo-image={icon} onclick={() => goHome(stack)}
        title={_('Back to home')} aria-label={_('Back to home')}>
  {#if icon}<img src={icon} alt="" />{:else}K{/if}
</button>

<style>
  .kb-logo {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    height: 1.75rem;
    border: 0;
    border-radius: 0.375rem;
    background: var(--kb-accent);
    color: #fff;
    font-weight: 700;
    font-size: 0.9rem;
    cursor: pointer;
  }
  .kb-logo-image {
    width: auto;
    height: var(--kb-header-mark, 1.75rem);
    padding: 0;
    border-radius: 0;
    background: none;
  }
  .kb-logo-image img {
    display: block;
    height: 100%;
    width: auto;
    max-width: 12rem;
  }
</style>
