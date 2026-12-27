<script lang="ts">
  /**
   * MenuSidebar.svelte — sidebar-tree consuming `get_menu` (kitebase PLUGIN_MODEL.md §9.6).
   *
   * Renders the composed, filtered, ordered tree for one menu root and, on leaf
   * click, opens the target page via PanelPage. Sidebar clicks are a change of
   * work (UI_ARCHITECTURE §3.1) — clear the stack rather than pushing on top of
   * whatever was open before.
   */
  import { api } from '$kitebase/api/client';
  import { _t } from '$kitebase/i18n';
  import { errorText } from '$kitebase/api/envelope';
  import { getContext } from 'svelte';
  import { stack as globalStack, type StackInstance } from '$kitebase/stack/stack.svelte';
  import PanelPage from './PanelPage.svelte';
  import { resolveIcon } from './icons';
  import { msgbox } from './msgbox.svelte';
  import { applyResult } from './resultAction';
  import { tabs } from '../chrome/tabs';
  import { home, leaveStack } from '../chrome/home.svelte';
  import { layout, type TreeControl } from '../chrome/layout.svelte';

  interface MenuNode {
    id: string;
    label: string;
    icon?: string;
    action?: string;
    panel?: string;
    /** action: endpoint — the operation, its arguments, and what to ask first */
    op?: string;
    params?: Record<string, unknown>;
    confirm?: string;
    /** action: url — the address, and `_blank` to open it in a new tab */
    url?: string;
    target?: string;
    children?: MenuNode[];
    [key: string]: unknown;
  }

  interface Props {
    rootId?: string;
  }

  let { rootId = 'main' }: Props = $props();

  const stack = getContext<StackInstance>('kb:stack') ?? globalStack;

  let items = $state<MenuNode[]>([]);
  let error = $state<string | null>(null);
  let openedId = $state<string | null>(null);
  // With tabs, the entry of the one in front
  const activeId = $derived($tabs.enabled
    ? $tabs.list.find((t) => t.id === $tabs.active)?.key ?? null : openedId);
  let expanded = $state<Set<string>>(new Set());
  /** The item whose operation is running: it must not be clicked twice. */
  let running = $state<string | null>(null);

  function collectGroupIds(nodes: MenuNode[]): string[] {
    const ids: string[] = [];
    for (const node of nodes) {
      if (node.children?.length) {
        ids.push(node.id, ...collectGroupIds(node.children));
      }
    }
    return ids;
  }

  async function load(id: string) {
    error = null;
    try {
      const res = await api.endpoint('get_menu', { id });
      if (res.status === 'success') {
        const data = res.data as { items?: MenuNode[]; home_page?: string };
        items = data.items ?? [];
        home.page = data.home_page ?? null;
        expanded = new Set(collectGroupIds(items));
      } else {
        error = errorText(res, 'Unknown error');
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  /** Every group, closed or open: one gesture for the whole tree. */
  const allGroups = $derived(collectGroupIds(items));
  const anyExpanded = $derived(expanded.size > 0);

  function toggleAll() {
    expanded = anyExpanded ? new Set() : new Set(allGroups);
  }

  // Lent to the chrome: the button that folds the whole tree lives outside it.
  $effect(() => {
    const control: TreeControl = {
      get hasGroups() { return allGroups.length > 0; },
      get anyExpanded() { return anyExpanded; },
      toggleAll,
    };
    layout.tree = control;
    return () => { if (layout.tree === control) layout.tree = null; };
  });

  function toggle(id: string) {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    expanded = next;
  }

  async function open(node: MenuNode, copy = false) {
    if (node.action === 'endpoint') return runEndpoint(node);
    if (node.action === 'url') return openUrl(node);
    if (node.action !== 'stack_push' || !node.panel) return;
    if ($tabs.enabled) {
      if (!tabs.open({ key: node.id, label: node.label }, [PanelPage, { panelId: node.panel }], copy)) {
        void msgbox.alert(_t('{n} tabs are open: close one first', { n: tabs.max }));
      }
      return;
    }
    if (!(await leaveStack(stack))) return;
    openedId = node.id;
    stack.push(PanelPage, { panelId: node.panel });
  }

  /**
   * `action: url` — a link out of the application: another page of the same
   * site (a dashboard next to the admin) or another site. In this tab by
   * default, in a new one with `target: _blank`.
   */
  function openUrl(node: MenuNode) {
    if (typeof node.url !== 'string' || !node.url) return;
    if (node.target === '_blank') window.open(node.url, '_blank', 'noopener');
    else window.location.assign(node.url);
  }

  /**
   * `action: endpoint` — a menu item that DOES something instead of opening a
   * page (kitebase PLUGIN_MODEL.md §9.4). The client stays generic: it knows how to ask, how to
   * confirm and what to do with an answer, and nothing about what the operation
   * means. `confirm` is a yes/no question and only that — an operation that
   * needs a *value* is a page, not a menu item that fires. What the answer
   * turns into is `applyResult`, shared with every other place a command runs.
   */
  async function runEndpoint(node: MenuNode) {
    const confirmText = typeof node.confirm === 'string' ? node.confirm : null;
    if (confirmText && !(await msgbox.confirm(confirmText, node.label))) return;

    running = node.id;
    try {
      const res = await api.endpoint(node.op as string, (node.params ?? {}) as Record<string, unknown>);
      await applyResult(res, {
        title: node.label, stack: $tabs.enabled ? tabs.opener(node.label) : stack,
      });
    } catch (e) {
      await msgbox.error(e instanceof Error ? e.message : String(e), undefined, node.label);
    } finally {
      running = null;
    }
  }

  // Back home (the logo, the title) nothing in the menu is open any more.
  $effect(() => stack.subscribe((pages) => { if (pages.length === 0) openedId = null; }));

  // Keyed on what it fetches: an effect re-runs whenever anything it read
  // changes, which with spread props includes "the parent re-rendered". Here a
  // spurious run would re-expand every group the user had collapsed, undoing a
  // gesture with no visible cause.
  let loadedRoot: string | null = null;
  $effect(() => {
    if (rootId === loadedRoot) return;
    loadedRoot = rootId;
    load(rootId);
  });
</script>

<nav class="px-2 pb-4 text-sm">
  {#if error}
    <div class="px-2 py-1 text-xs text-danger">{error}</div>
  {/if}

  {#snippet renderNodes(nodes: MenuNode[], depth: number)}
    {#each nodes as node (node.id)}
      {@const Icon = resolveIcon(node.icon)}
      {@const isGroup = !!node.children?.length}
      <div>
        <button
          type="button"
          class="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-kb-text hover:bg-kb-surface-hover"
          class:bg-kb-surface-hover={activeId === node.id}
          class:font-medium={isGroup}
          class:opacity-60={running === node.id}
          style="padding-left: {8 + depth * 14}px"
          disabled={running === node.id}
          onclick={(e) => (isGroup ? toggle(node.id) : open(node, e.ctrlKey || e.metaKey))}
          onauxclick={(e) => { if (e.button === 1 && !isGroup) { e.preventDefault(); void open(node, true); } }}
        >
          {#if Icon}
            <Icon size={15} class="shrink-0 text-kb-text-muted" />
          {/if}
          <span class="truncate">{node.label}</span>
        </button>
        {#if isGroup && expanded.has(node.id)}
          {@render renderNodes(node.children ?? [], depth + 1)}
        {/if}
      </div>
    {/each}
  {/snippet}

  {@render renderNodes(items, 0)}
</nav>
