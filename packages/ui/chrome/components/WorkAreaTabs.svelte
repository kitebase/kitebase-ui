<script lang="ts">
  import { beforeNavigate } from '$app/navigation';
  import { getContext, onMount, setContext, tick, type Snippet } from 'svelte';
  import { get } from 'svelte/store';
  import { Plus, X } from '@lucide/svelte';
  import StackContainer from '$kitebase/stack/StackContainer.svelte';
  import HelpGuide from '$kitebase/components/HelpGuide.svelte';
  import { msgbox } from '$kitebase/components/msgbox.svelte';
  import { hasUnsaved, mayLeave } from '$kitebase/stack/unsaved';
  import { _, _t } from '$kitebase/i18n';
  import { tabs, type Tab } from '../tabs';

  // The Desktop work-area with tabs: the variant where a menu
  // entry opens beside what is being done instead of over it (rules in tabs.ts).
  // The tabs behind stay mounted, invisible, like the covered pages of a stack.
  const host = getContext<{ content?: Snippet }>('kb:chrome-content');

  // The home has no tab: what it opens gets one.
  setContext('kb:stack', tabs.opener());

  onMount(() => {
    tabs.enable(true);
    return () => tabs.enable(false);
  });

  const front = $derived($tabs.list.find((t) => t.id === $tabs.active) ?? null);

  // Where the keyboard was in each tab, to put it back there.
  const focused = new Map<string, HTMLElement>();

  $effect(() => {
    const id = $tabs.active;
    if (!id) return;
    void tick().then(() => {
      const el = focused.get(id);
      if (el?.isConnected) el.focus();
    });
  });

  async function close(tab: Tab) {
    const frames = get(tab.stack).map((page) => page.id);
    // What is about to be lost is shown while it is asked about
    if (hasUnsaved(frames)) tabs.activate(tab.id);
    if (!(await mayLeave(frames))) return;
    tabs.close(tab.id);
    focused.delete(tab.id);
  }

  function blank() {
    if (!tabs.blank()) void msgbox.alert(_t('{n} tabs are open: close one first', { n: tabs.max }));
  }

  // Browser Back with the home in front: a blank tab closes, and the home shown
  // over the tabs gives way to them. A tab with pages is its StackContainer's,
  // which hears the same Back: the change waits for it, or the tab just brought
  // to the front would take the gesture as its own.
  beforeNavigate(({ type, cancel }) => {
    if (type !== 'popstate' || $tabs.list.length === 0) return;
    if (!front) {
      cancel();
      const last = $tabs.list.at(-1)!.id;
      queueMicrotask(() => tabs.activate(last));
    } else if (front.blank) {
      cancel();
      const { id } = front;
      queueMicrotask(() => tabs.close(id));
    }
  });

  const nameOf = (tab: Tab) => (tab.blank ? _('Home') : tab.label || _('Page')) + (tab.n > 1 ? ` (${tab.n})` : '');
  const homeShown = $derived(!front || front.blank);
</script>

<div class="kb-tabs-area">
  {#if $tabs.list.length > 0}
    <div class="kb-tabs-bar">
      {#each $tabs.list as tab (tab.id)}
        <div class="kb-tab" class:active={tab.id === $tabs.active}>
          <button type="button" class="kb-tab-name" title={nameOf(tab)}
                  aria-current={tab.id === $tabs.active ? 'page' : undefined}
                  onclick={() => tabs.activate(tab.id)}
                  onauxclick={(e) => { if (e.button === 1) { e.preventDefault(); void close(tab); } }}>
            {nameOf(tab)}
          </button>
          <button type="button" class="kb-tab-close" onclick={() => close(tab)}
                  title={_('Close the tab')} aria-label={_('Close the tab')}>
            <X class="h-3.5 w-3.5" />
          </button>
        </div>
      {/each}
      <button type="button" class="kb-tab-new" onclick={blank}
              title={_('New tab on the home')} aria-label={_('New tab on the home')}>
        <Plus class="h-4 w-4" />
      </button>
    </div>
  {/if}

  <div class="kb-tabs-body">
    <div class="kb-tabs-home" class:behind={!homeShown} inert={!homeShown}>
      {@render host?.content?.()}
    </div>
    {#each $tabs.list as tab (tab.id)}
      {#if !tab.blank}
        <div class="kb-tab-pane" class:behind={tab.id !== $tabs.active} inert={tab.id !== $tabs.active}
             onfocusin={(e) => focused.set(tab.id, e.target as HTMLElement)}>
          <StackContainer stack={tab.stack} active={tab.id === $tabs.active} closable />
        </div>
      {/if}
    {/each}
  </div>
  <!-- One guide for the whole work area, whatever chrome is around it -->
  <HelpGuide />
</div>

<style>
  .kb-tabs-area {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
  }
  .kb-tabs-bar {
    display: flex;
    flex: 0 0 auto;
    align-items: stretch;
    gap: 0.125rem;
    padding: 0.25rem 0.5rem 0;
    overflow-x: auto;
    border-bottom: 1px solid var(--kb-border);
    background: var(--kb-bg);
  }
  .kb-tab {
    display: flex;
    flex: 0 1 12rem;
    align-items: center;
    min-width: 5rem;
    border: 1px solid transparent;
    border-bottom: 0;
    border-radius: 0.375rem 0.375rem 0 0;
    color: var(--kb-text-muted);
  }
  .kb-tab:hover {
    background: var(--kb-surface-hover);
  }
  .kb-tab.active {
    border-color: var(--kb-border);
    background: var(--kb-surface);
    color: var(--kb-text);
    font-weight: 600;
  }
  .kb-tab-name {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    padding: 0.3rem 0.25rem 0.3rem 0.6rem;
    font-size: 0.82rem;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }
  .kb-tab-close,
  .kb-tab-new {
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    border-radius: 0.25rem;
    color: var(--kb-text-muted);
    cursor: pointer;
  }
  .kb-tab-close {
    margin-right: 0.3rem;
    padding: 0.1rem;
  }
  .kb-tab-new {
    margin: 0.125rem 0 0.25rem 0.125rem;
    padding: 0.125rem 0.3rem;
  }
  .kb-tab-close:hover,
  .kb-tab-new:hover {
    background: var(--kb-surface-hover);
    color: var(--kb-text);
  }
  /* UI_ARCHITECTURE §2.4: a defined height for the pages, scrolled by them */
  .kb-tabs-body {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
  }
  .kb-tabs-home,
  .kb-tab-pane {
    position: absolute;
    inset: 0;
  }
  .kb-tabs-home {
    overflow: auto;
    padding: 1.5rem;
  }
  .kb-tab-pane {
    background: var(--kb-bg);
  }
  /* Laid out all the same, so lists keep their size and their scroll */
  .behind {
    visibility: hidden;
  }
</style>
