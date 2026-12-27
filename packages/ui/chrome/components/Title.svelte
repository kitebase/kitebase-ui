<script lang="ts">
  import { getContext } from 'svelte';
  import { authStore } from '../../auth/store.svelte';
  import { serverConfig } from '../../api/serverConfig.svelte';
  import { _ } from '../../i18n';
  import { goHome } from '../home.svelte';
  import { stack as globalStack, type StackInstance } from '../../stack/stack.svelte';

  // The app title, from config.yaml `title`, and `client.header.subtitle`
  // under it. In the compact header the subtitle sits beside the title, small;
  // a header given a height stacks them. Like the logo, it leads home.
  const title = $derived(
    (serverConfig.config as Record<string, unknown> | undefined)?.app_title as string | undefined ?? 'Kitebase'
  );
  const header = $derived(authStore.client?.header ?? {});
  const stack = getContext<StackInstance>('kb:stack') ?? globalStack;
</script>

<button type="button" class="kb-title" class:kb-title-stacked={header.height}
        onclick={() => goHome(stack)} title={_('Back to home')}>
  <span class="kb-title-main">{title}</span>
  {#if header.subtitle}<span class="kb-title-sub">{header.subtitle}</span>{/if}
</button>

<style>
  .kb-title {
    display: inline-flex;
    align-items: baseline;
    gap: 0.5rem;
    border: 0;
    background: none;
    padding: 0;
    text-align: left;
    cursor: pointer;
  }
  .kb-title-main {
    font-weight: 600;
    font-size: 0.95rem;
    color: var(--kb-text);
  }
  .kb-title-sub {
    font-size: 0.78rem;
    color: var(--kb-text-muted);
  }
  .kb-title-stacked {
    flex-direction: column;
    align-items: flex-start;
    gap: 0;
  }
  .kb-title-stacked .kb-title-main {
    font-size: 1.1rem;
    line-height: 1.2;
  }
  .kb-title-stacked .kb-title-sub {
    font-size: 0.85rem;
  }
</style>
