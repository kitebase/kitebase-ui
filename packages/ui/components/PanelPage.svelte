<script lang="ts">
  /**
   * PanelPage.svelte — generic bridge for `stack.push(PanelPage, { panelId })`.
   *
   * Resolves a page id via `get_page` and renders it with PanelRenderer. This is
   * the missing link between a menu leaf's `action: stack_push, panel: <id>` and
   * the Stack, which only knows how to push resolved components (kitebase PLUGIN_MODEL.md §9.4).
   */
  import { getContext, setContext } from 'svelte';
  import { api } from '$kitebase/api/client';
  import { errorText } from '$kitebase/api/envelope';
  import { stack as globalStack, type StackInstance } from '$kitebase/stack/stack.svelte';
  import { FRAMES, mayLeave } from '$kitebase/stack/unsaved';
  import PanelRenderer from './PanelRenderer.svelte';

  interface Props {
    panelId: string;
    /** The rest: what opened the page handed it, the trigger of its content. */
    [prop: string]: unknown;
  }

  let { panelId, ...props }: Props = $props();
  const trigger = $derived(Object.keys(props).length > 0 ? props : undefined);

  // What the views inside know about where they are: their remembered state
  // is per page, not per table (DataView, getStateKey). A page component lives
  // for one id: the stack and the home key it by the id they show.
  // svelte-ignore state_referenced_locally
  setContext('kb:page', panelId);

  // A page opened over another one has a way back to it, as a form has; one a
  // menu opens is the bottom of its stack, and has nowhere to go back to, unless
  // the stack is a tab's: there going back closes the tab.
  const stack = getContext<StackInstance>('kb:stack') ?? globalStack;
  const hasBack = stack.length > 1 || getContext<boolean>('kb:closable') === true;
  const frame = (getContext<string[]>(FRAMES) ?? []).slice(-1);

  async function back() {
    if (await mayLeave(frame)) stack.pop();
  }

  let panel = $state<Record<string, unknown> | null>(null);
  let error = $state<string | null>(null);
  let loading = $state(false);

  async function load(id: string) {
    panel = null;
    error = null;
    loading = true;
    try {
      const res = await api.endpoint('get_page', { id });
      if (res.status === 'success') {
        panel = res.data as Record<string, unknown>;
      } else {
        error = errorText(res, 'Unknown error');
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  // Fetch when the id changes, and only then. Without the guard the effect
  // re-runs whenever the parent re-renders — which the stack does on every push
  // and pop — and `load` starts by clearing `panel`, so the whole subtree is
  // destroyed and rebuilt. Everything the view was holding goes with it: the
  // rules being applied, the quick search, the loaded pages, the selection. It
  // looked like a reload; it was a different component each time.
  let loadedId: string | null = null;
  $effect(() => {
    if (panelId === loadedId) return;
    loadedId = panelId;
    load(panelId);
  });
</script>

<div class="h-full w-full overflow-hidden">
  {#if loading}
    <div class="flex h-full items-center justify-center gap-2 text-sm text-kb-text-muted">
      <div
        class="h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent"
      ></div>
      Loading…
    </div>
  {:else if error}
    <div class="flex h-full items-center justify-center p-4">
      <div class="rounded border border-danger/30 bg-kb-danger-subtle p-4 text-sm text-danger">
        <strong>Error:</strong>
        {error}
      </div>
    </div>
  {:else if panel}
    <PanelRenderer {panel} {trigger} onBack={hasBack ? back : undefined} />
  {/if}
</div>
