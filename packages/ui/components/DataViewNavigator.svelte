<script lang="ts">
  /**
   * DataViewNavigator.svelte — icon-only CRUD toolbar for DataView.
   *
   * Derives button visibility from:
   *   1. Mode defaults (browser / lookup / readonly)
   *   2. + show: [...] from NavigatorConfig
   *   3. - hide: [...] from NavigatorConfig
   *
   * Toolbar command buttons (scope: row/selection/global) are injected
   * between the CRUD group and the filter group.
   *
   * Auto-items (load_more, commands) obey their own condition AND hide list.
   */

  import { commandApplies } from './commandWhen';
  import {
    Plus, Pencil, Trash2, Check, X,
    Funnel, Search,
    Group, Download, Printer,
    RefreshCw, Ellipsis,
    ChevronDown, SquareCheckBig, Zap, ArrowUpDown,
    Table2, LayoutGrid, ListTree, Kanban,
  } from '@lucide/svelte';
  import { tick, untrack } from 'svelte';
  import type { NavigatorConfig, CommandItem } from './dataview.types';
  import { commandLabel } from './dataview.types';
  import { visibleButtons } from './navigator.visibility';
  import { resolveIcon } from './icons';
  import { _, _t } from '../i18n';

  const LOAD_MORE_OPTIONS = [50, 100, 500];

  // ── Props ──────────────────────────────────────────────────────────────────

  let {
    config = undefined as NavigatorConfig | undefined,
    // Data state
    filterMode = false,
    loading = false,
    loadingMore = false,
    hasMore = false,
    rowCount = 0,
    filteredCount = null as number | null,
    totalCount = null as number | null,
    selectedCount = 0,
    runningCommands = new Set<string>(),
    activeRowId = null as unknown,
    // The row in hand, as loaded: what a command's `when` reads
    activeRow = null as Record<string, unknown> | null,
    // Actions
    onAdd = undefined as (() => void) | undefined,
    onEdit = undefined as (() => void) | undefined,
    onDelete = undefined as (() => void) | undefined,
    onAccept = undefined as (() => void) | undefined,
    onCancel = undefined as (() => void) | undefined,
    selectMode = false,
    movable = false,
    reorderMode = false,
    onToggleReorder = undefined as (() => void) | undefined,
    onToggleFilter = undefined as (() => void) | undefined,
    onToggleSelect = undefined as (() => void) | undefined,
    onExport = undefined as (() => void) | undefined,
    onRefresh = undefined as (() => void) | undefined,
    onLoadMore = undefined as ((n: number) => void) | undefined,
    // Back to the view as declared; `canReset` says there is something to undo.
    canReset = false,
    onReset = undefined as (() => void) | undefined,
    onCommand = undefined as ((cmd: CommandItem) => void) | undefined,
    // Quick search — the everyday gesture, so it lives in the row that already
    // exists rather than in one of its own (querybuilder.md §7).
    searchable = false,
    searchValue = '',
    onSearch = undefined as ((text: string) => void) | undefined,
    // The rule editor: a deliberate act, so a button rather than a gesture.
    rulesActive = false,
    onOpenRules = undefined as (() => void) | undefined,
    // Prepared filters: offered by the funnel, the one in force shown as a
    // chip beside the search, which opens it again or takes it off.
    presets = [] as Array<{ id: string; label?: string; form?: unknown }>,
    activePreset = null as string | null,
    presetText = '',
    onPreset = undefined as ((id: string) => void) | undefined,
    onClearPreset = undefined as (() => void) | undefined,
    // The renderers the view switches between (`allow_views`); shown from two.
    views = [] as string[],
    activeView = 'table',
    onViewChange = undefined as ((type: string) => void) | undefined,
  }: {
    config?: NavigatorConfig;
    filterMode?: boolean;
    loading?: boolean;
    loadingMore?: boolean;
    hasMore?: boolean;
    rowCount?: number;
    filteredCount?: number | null;
    totalCount?: number | null;
    selectedCount?: number;
    /** The commands at work now: not sent again until they answer. */
    runningCommands?: Set<string>;
    activeRowId?: unknown;
    activeRow?: Record<string, unknown> | null;
    onAdd?: () => void;
    onEdit?: () => void;
    onDelete?: () => void;
    onAccept?: () => void;
    onCancel?: () => void;
    selectMode?: boolean;
    /** Rows ordered by hand (a collection with a sequence): the reorder button. */
    movable?: boolean;
    reorderMode?: boolean;
    onToggleReorder?: () => void;
    onToggleFilter?: () => void;
    onToggleSelect?: () => void;
    onExport?: () => void;
    onRefresh?: () => void;
    onLoadMore?: (n: number) => void;
    canReset?: boolean;
    onReset?: () => void;
    onCommand?: (cmd: CommandItem) => void;
    searchable?: boolean;
    searchValue?: string;
    onSearch?: (text: string) => void;
    rulesActive?: boolean;
    onOpenRules?: () => void;
    presets?: Array<{ id: string; label?: string; form?: unknown }>;
    activePreset?: string | null;
    presetText?: string;
    onPreset?: (id: string) => void;
    onClearPreset?: () => void;
    views?: string[];
    activeView?: string;
    onViewChange?: (type: string) => void;
  } = $props();

  const VIEW_BUTTONS: Record<string, { icon: typeof Table2; label: string }> = {
    table: { icon: Table2, label: 'Table' },
    tree:  { icon: ListTree, label: 'Tree' },
    cards: { icon: LayoutGrid, label: 'Cards' },
    kanban: { icon: Kanban, label: 'Board' },
  };

  // ── Visibility resolution ──────────────────────────────────────────────────

  const mode = $derived(config?.mode ?? 'browser');

  /**
   * In a form, the rows of a collection are typed in between the fields: Tab
   * goes from the fields to the grid and on, not through the buttons, which
   * keep their keys (Ins, Enter, Del) and the mouse. Kept on what renders
   * later, a menu opening or a button appearing.
   */
  function outOfTabOrder(el: HTMLElement) {
    if (mode !== 'buffered') return;
    const apply = () => el.querySelectorAll('button, input').forEach((b) => b.setAttribute('tabindex', '-1'));
    apply();
    const watch = new MutationObserver(apply);
    watch.observe(el, { childList: true, subtree: true });
    return () => watch.disconnect();
  }

  const visibleSet = $derived(visibleButtons(config));

  // Column filters and ticks live in the grid's header and first column: on
  // the cards and the board they would toggle something nobody sees.
  const GRID_ONLY = new Set(['filter', 'select']);

  function isVisible(id: string): boolean {
    if ((activeView === 'cards' || activeView === 'kanban') && GRID_ONLY.has(id)) return false;
    return visibleSet.has(id);
  }

  // ── Commands ───────────────────────────────────────────────────────────────
  // All of them sit in the [⚡] menu, one place the user learns once; a
  // command with `toolbar: true` is also a button of its own. The scope only
  // says when a command can run: what it does is the server's.

  // A command with `when` shows only for a row that satisfies it; the menu
  // stays where it is, so it does not come and go as the cursor moves
  const declared = $derived(config?.commands ?? []);
  const commands = $derived(declared.filter(c => commandApplies(c.when, activeRow)));
  const toolbarCmds = $derived(commands.filter(c => c.toolbar));
  let commandsOpen = $state(false);
  let commandsMenu = $state<HTMLElement | null>(null);

  /**
   * Open the [⚡] menu from the keyboard (Space on the grid), with the focus on
   * its first command that can run. False when the view declares none, so the
   * key stays the browser's.
   */
  export function openCommands(): boolean {
    if (declared.length === 0) return false;
    commandsOpen = true;
    tick().then(() => commandsMenu?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus());
    return true;
  }

  /** Escape closes the menu and nothing else: the frame under it stays. */
  function menuKey(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    commandsOpen = false;
  }

  function cmdDisabled(cmd: CommandItem): boolean {
    if (runningCommands.has(cmd.id)) return true;
    return cmd.scope === 'row' ? !hasRow : cmd.scope === 'selection' ? !hasSel : false;
  }

  /** The label with its key, the way the menu teaches it: "Archive (A)". */
  function cmdLabel(cmd: CommandItem): string {
    const name = commandLabel(cmd);
    return cmd.key ? `${name} (${String(cmd.key).toUpperCase()})` : name;
  }

  // ── Prepared filters ───────────────────────────────────────────────────────
  // With presets the funnel opens a menu: the presets first, the everyday
  // choice, then the rule editor. Without, it opens the editor as always.
  let presetsOpen = $state(false);

  function presetMenuKey(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    presetsOpen = false;
  }

  // ── Row-active state ───────────────────────────────────────────────────────

  const hasRow = $derived(activeRowId != null);
  const hasSel = $derived(selectedCount > 0);

  // ── Load more dropdown ─────────────────────────────────────────────────────
  // Also the home of "Reset view", so it stays where a queried view is even
  // when every row is loaded. A buffered view holds no query to reset.

  let loadMoreOpen = $state(false);
  const showReset = $derived(!!onReset && mode !== 'buffered');
  const showPaging = $derived(
    (hasMore || loadingMore || showReset) && !(config?.hide ?? []).includes('load_more'),
  );

  // ── Quick search ───────────────────────────────────────────────────────────
  // Typing is local: the query leaves on Enter, never while typing. Every
  // emission is an ILIKE over several columns of a table that may hold a
  // million rows, and running one at each pause spends it on text the user has
  // not finished thinking. It also makes the box editable — clear it, retype,
  // correct a letter — without a set changing underneath.
  //
  // Escape and the × clear it and ask for the whole set back: one query, meant.

  // The box starts from the value in force; the effect below keeps following it.
  let searchText = $state(untrack(() => searchValue));
  let emitted = untrack(() => searchValue);

  // Follow the value from outside (a restored view, a reset) without undoing
  // what the user is typing: only a value we did not send ourselves wins.
  $effect(() => {
    if (searchValue !== emitted) {
      emitted = searchValue;
      searchText = searchValue;
    }
  });

  function emitSearch(text: string) {
    emitted = text;
    onSearch?.(text);
  }

  function handleSearchInput(e: Event) {
    searchText = (e.target as HTMLInputElement).value;
  }

  function handleSearchKey(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      if (searchText !== emitted) emitSearch(searchText);
    } else if (e.key === 'Escape' && searchText) {
      e.stopPropagation();   // the stack listens for Escape: clearing is not leaving
      searchText = '';
      emitSearch('');
    }
  }

  function clearSearch() {
    searchText = '';
    if (emitted !== '') emitSearch('');
  }
</script>

{#if loadMoreOpen}
  <div class="kb-nav-overlay" role="presentation" onclick={() => (loadMoreOpen = false)}></div>
{/if}
{#if commandsOpen}
  <div class="kb-nav-overlay" role="presentation" onclick={() => (commandsOpen = false)}></div>
{/if}
{#if presetsOpen}
  <div class="kb-nav-overlay" role="presentation" onclick={() => (presetsOpen = false)}></div>
{/if}

<div class="kb-navigator" {@attach outOfTabOrder}>

  <!-- ── Left group ─────────────────────────────────────────────────────── -->
  <div class="kb-nav-left">

    <!-- CRUD group -->
    {#if isVisible('add')}
      <button class="kb-nav-btn" title={_('Add (Ins)')} onclick={onAdd}>
        <Plus size={14} />
      </button>
    {/if}

    {#if isVisible('edit')}
      <button class="kb-nav-btn" title={_('Edit (Enter)')} disabled={!hasRow} onclick={onEdit}>
        <Pencil size={14} />
      </button>
    {/if}

    {#if isVisible('delete')}
      <button class="kb-nav-btn kb-nav-btn-danger" title={_('Delete (Del)')} disabled={!hasRow} onclick={onDelete}>
        <Trash2 size={14} />
      </button>
    {/if}

    {#if isVisible('accept')}
      {@const acceptDisabled = mode === 'batch' ? false : !hasRow}
      <button class="kb-nav-btn kb-nav-btn-primary" title={_('Accept (Enter)')} disabled={acceptDisabled} onclick={onAccept}>
        <Check size={14} />
      </button>
    {/if}

    {#if isVisible('cancel')}
      <button class="kb-nav-btn" title={_('Cancel (Esc)')} onclick={onCancel}>
        <X size={14} />
      </button>
    {/if}

    <!-- Commands menu (auto — visible when the view declares any) -->
    {#if declared.length > 0}
      <div class="kb-nav-loadmore-wrap">
        <button
          class="kb-nav-btn"
          title={_('Commands')}
          onclick={() => (commandsOpen = !commandsOpen)}
        >
          <Zap size={14} />
        </button>
        {#if commandsOpen}
          <div class="kb-nav-loadmore-menu" role="menu" tabindex="-1"
               bind:this={commandsMenu} onkeydown={menuKey}>
            {#each commands as cmd (cmd.id)}
              <button class="kb-nav-menu-item" role="menuitem"
                disabled={cmdDisabled(cmd)}
                onclick={() => { commandsOpen = false; onCommand?.(cmd); }}>
                {cmdLabel(cmd)}
              </button>
            {:else}
              <button class="kb-nav-menu-item" role="menuitem" disabled>
                {_('No command for this row')}
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}

    <!-- Promoted commands (toolbar: true): an icon alone, like the buttons
         beside it, named by the tooltip; the label shows only without one. -->
    {#each toolbarCmds as cmd (cmd.id)}
      {@const Icon = resolveIcon(cmd.icon)}
      <button
        class="kb-nav-btn"
        title={cmdLabel(cmd)}
        aria-label={commandLabel(cmd)}
        disabled={cmdDisabled(cmd)}
        onclick={() => onCommand?.(cmd)}
      >
        {#if Icon}
          <Icon size={14} />
        {:else}
          <Ellipsis size={14} />
          <span class="kb-nav-label">{commandLabel(cmd)}</span>
        {/if}
      </button>
    {/each}

    <!-- Separator before data tools -->
    {#if (isVisible('add') || isVisible('edit') || isVisible('delete') || commands.length > 0) && (isVisible('filter') || isVisible('search') || isVisible('export') || isVisible('refresh'))}
      <span class="kb-nav-sep" aria-hidden="true"></span>
    {/if}

    <!-- Select (multi-row checkboxes) -->
    {#if isVisible('select')}
      <button
        class="kb-nav-btn"
        class:kb-nav-btn-active={selectMode}
        title={_('Multiple selection')}
        onclick={onToggleSelect}
      >
        <SquareCheckBig size={14} />
      </button>
    {/if}

    <!-- Reorder: the rows move by hand, by the handle or Alt+Up / Alt+Down -->
    {#if movable}
      <button
        class="kb-nav-btn"
        class:kb-nav-btn-active={reorderMode}
        title={_('Reorder the rows')}
        aria-pressed={reorderMode}
        onclick={onToggleReorder}
      >
        <ArrowUpDown size={14} />
      </button>
    {/if}

    <!-- Column filter: refines what is already loaded, no round trip. -->
    {#if isVisible('filter')}
      <button
        class="kb-nav-btn"
        class:kb-nav-btn-active={filterMode}
        title={_('Column filter')}
        onclick={onToggleFilter}
      >
        <Search size={14} />
      </button>
    {/if}

    <!-- The rule editor, and the funnel belongs to it: this is the filter that
         chooses which rows exist for the view at all, while the one beside it
         refines what is already loaded. It stays lit while a filter is in force. -->
    {#if onOpenRules && isVisible('search') && presets.length > 0}
      <div class="kb-nav-loadmore-wrap">
        <button
          class="kb-nav-btn"
          class:kb-nav-btn-active={rulesActive || !!activePreset}
          title={_('Filters')}
          aria-haspopup="menu"
          aria-expanded={presetsOpen}
          onclick={() => (presetsOpen = !presetsOpen)}
        >
          <Funnel size={14} />
        </button>
        {#if presetsOpen}
          <div class="kb-nav-loadmore-menu" role="menu" tabindex="-1" onkeydown={presetMenuKey}>
            {#each presets as p (p.id)}
              <button class="kb-nav-menu-item kb-nav-preset-item" role="menuitemradio"
                aria-checked={p.id === activePreset}
                onclick={() => { presetsOpen = false; onPreset?.(p.id); }}>
                <span class="kb-nav-preset-mark">{#if p.id === activePreset}<Check size={12} />{/if}</span>
                {p.label ?? p.id}{#if p.form}&hellip;{/if}
              </button>
            {/each}
            <div class="kb-nav-menu-sep" role="separator"></div>
            <button class="kb-nav-menu-item kb-nav-preset-item" role="menuitem"
              onclick={() => { presetsOpen = false; onOpenRules?.(); }}>
              <span class="kb-nav-preset-mark"></span>
              {_('Advanced search')}&hellip;
            </button>
          </div>
        {/if}
      </div>
    {:else if onOpenRules && isVisible('search')}
      <button
        class="kb-nav-btn"
        class:kb-nav-btn-active={rulesActive}
        title={_('Advanced search')}
        onclick={onOpenRules}
      >
        <Funnel size={14} />
      </button>
    {/if}

    <!-- GroupBy (placeholder — Sprint 4) -->
    {#if isVisible('groupby')}
      <button class="kb-nav-btn" title={_('Group by')} disabled>
        <Group size={14} />
      </button>
    {/if}

    <!-- Export -->
    {#if isVisible('export')}
      <button class="kb-nav-btn" title={_('Export (F7)')} onclick={onExport}>
        <Download size={14} />
      </button>
    {/if}

    <!-- Print (placeholder) -->
    {#if isVisible('print')}
      <button class="kb-nav-btn" title={_('Print (F5)')} disabled>
        <Printer size={14} />
      </button>
    {/if}

    <!-- Refresh -->
    {#if isVisible('refresh')}
      <button class="kb-nav-btn" title={_('Refresh (F6)')} onclick={onRefresh}>
        <RefreshCw size={14} />
      </button>
    {/if}

    <!-- Paging menu (auto — load more when there is more, and Reset view) -->
    {#if showPaging}
      <div class="kb-nav-loadmore-wrap">
        <button
          class="kb-nav-btn kb-nav-loadmore-btn"
          class:kb-nav-btn-active={canReset}
          title={hasMore ? _('Load more') : _('View')}
          onclick={() => (loadMoreOpen = !loadMoreOpen)}
          disabled={loadingMore}
        >
          {#if loadingMore}
            <div class="kb-nav-spinner" aria-hidden="true"></div>
          {:else}
            <ChevronDown size={14} />
          {/if}
        </button>

        {#if loadMoreOpen}
          <div class="kb-nav-loadmore-menu" role="menu">
            {#if hasMore}
              {#each LOAD_MORE_OPTIONS as n (n)}
                <button class="kb-nav-menu-item" role="menuitem"
                  onclick={() => { loadMoreOpen = false; onLoadMore?.(n); }}>
                  {_t('Load {n} rows', { n })}
                </button>
              {/each}
              <div class="kb-nav-menu-sep" role="separator"></div>
              <button class="kb-nav-menu-item" role="menuitem"
                onclick={() => { loadMoreOpen = false; onLoadMore?.(0); }}>
                {_('Load all')}
              </button>
            {/if}
            {#if showReset}
              {#if hasMore}<div class="kb-nav-menu-sep" role="separator"></div>{/if}
              <button class="kb-nav-menu-item" role="menuitem"
                disabled={!canReset}
                onclick={() => { loadMoreOpen = false; onReset?.(); }}>
                {_('Reset view')}
              </button>
            {/if}
          </div>
        {/if}
      </div>
    {/if}

  </div>

  <!-- ── The preset in force: its name opens it again, the x takes it off ─ -->
  {#if activePreset}
    <div class="kb-nav-preset-chip">
      <button class="kb-nav-preset-name" title={presetText}
        onclick={() => onPreset?.(activePreset!)}>{presetText}</button>
      <button class="kb-nav-preset-clear" title={_('Remove the filter')}
        aria-label={_('Remove the filter')} onclick={onClearPreset}>
        <X size={12} />
      </button>
    </div>
  {/if}

  <!-- ── Quick search — elastic filler, no row of its own ───────────────── -->
  {#if searchable}
    <div class="kb-nav-search">
      <button
        class="kb-nav-search-go"
        title={_('Search (Enter)')}
        aria-label={_('Search (Enter)')}
        onclick={() => { if (searchText !== emitted) emitSearch(searchText); }}
      >
        <Search size={13} />
      </button>
      <input
        type="text"
        class="kb-nav-search-input"
        placeholder={_('Search…')}
        value={searchText}
        oninput={handleSearchInput}
        onkeydown={handleSearchKey}
        aria-label={_('Search…')}
      />
      {#if searchText}
        <button class="kb-nav-search-clear" title={_('Clear search')} onclick={clearSearch}>
          <X size={12} />
        </button>
      {/if}
    </div>
  {/if}

  <!-- ── Right group: count + spinner ──────────────────────────────────── -->
  <div class="kb-nav-right">
    {#if views.length > 1 && onViewChange}
      <div class="kb-nav-views" role="group" aria-label={_('View')}>
        {#each views as type (type)}
          {@const button = VIEW_BUTTONS[type]}
          {#if button}
            <button
              class="kb-nav-btn"
              class:kb-nav-btn-active={type === activeView}
              title={_(button.label)}
              aria-label={_(button.label)}
              aria-pressed={type === activeView}
              onclick={() => onViewChange?.(type)}
            >
              <button.icon size={14} />
            </button>
          {/if}
        {/each}
      </div>
    {/if}
    {#if loading}
      <div class="kb-nav-spinner" aria-label="Loading"></div>
    {/if}
    <span class="kb-nav-count">
      {#if filteredCount !== null}{filteredCount} / {/if}{rowCount}{#if totalCount !== null} / {totalCount}{/if}
      {#if selectedCount > 0}<span class="kb-nav-sel"> · {selectedCount} sel.</span>{/if}
    </span>
  </div>

</div>

<style>
  .kb-nav-preset-item {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }
  .kb-nav-preset-mark {
    display: inline-flex;
    width: 12px;
    flex-shrink: 0;
  }
  .kb-nav-preset-chip {
    display: flex;
    align-items: center;
    min-width: 0;
    max-width: 20rem;
    border: 1px solid var(--kb-accent-border);
    border-radius: 999px;
    background: var(--kb-accent-subtle);
    color: var(--kb-text);
    font-size: 0.75rem;
    flex-shrink: 1;
  }
  .kb-nav-preset-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 0.1rem 0.25rem 0.1rem 0.6rem;
    background: none;
    border: none;
    color: inherit;
    cursor: pointer;
  }
  .kb-nav-preset-clear {
    display: inline-flex;
    padding: 0.15rem 0.4rem 0.15rem 0.15rem;
    background: none;
    border: none;
    color: var(--kb-text-muted);
    cursor: pointer;
  }
  .kb-nav-preset-clear:hover { color: var(--kb-text); }

  .kb-navigator {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.2rem 0.5rem;
    border-bottom: 1px solid var(--kb-border);
    background: var(--kb-surface);
    flex-shrink: 0;
    gap: 0.25rem;
    min-height: 1.9rem;
  }

  .kb-nav-left {
    display: flex;
    align-items: center;
    gap: 0.15rem;
    flex-wrap: nowrap;
  }

  .kb-nav-views {
    display: flex;
    gap: 0.1rem;
    padding-right: 0.35rem;
    margin-right: 0.15rem;
    border-right: 1px solid var(--kb-border);
  }

  .kb-nav-right {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-shrink: 0;
  }

  /* ── Quick search ────────────────────────────────────────────────────────
     Elastic filler between the buttons and the counts: it takes the width
     nobody else wants and no height at all, so a view without a search pays
     nothing for the possibility of one. */

  .kb-nav-search {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    flex: 1 1 auto;
    min-width: 4rem;
    max-width: 22rem;
    margin: 0 0.4rem;
    padding: 0 0.35rem;
    height: 1.45rem;
    border: 1px solid var(--kb-border-input);
    border-radius: 0.25rem;
    background: var(--kb-bg);
    color: var(--kb-text-subtle);
  }

  .kb-nav-search:focus-within {
    border-color: var(--kb-accent, #3b82f6);
  }

  .kb-nav-search-input {
    flex: 1 1 auto;
    min-width: 0;
    border: none;
    outline: none;
    background: none;
    color: var(--kb-text);
    font-size: 0.72rem;
    line-height: 1.2;
  }

  .kb-nav-search-clear,
  .kb-nav-search-go {
    display: inline-flex;
    align-items: center;
    border: none;
    background: none;
    padding: 0;
    color: var(--kb-text-subtle);
    cursor: pointer;
  }

  .kb-nav-search-clear:hover,
  .kb-nav-search-go:hover {
    color: var(--kb-text);
  }

  /* ── Buttons ─────────────────────────────────────────────────────────── */

  .kb-nav-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    padding: 0.2rem 0.35rem;
    border: 1px solid transparent;
    border-radius: 0.25rem;
    background: none;
    color: var(--kb-text);
    cursor: pointer;
    transition: background 0.1s, border-color 0.1s, color 0.1s;
    line-height: 1;
  }

  .kb-nav-btn:hover:not(:disabled) {
    background: var(--kb-surface-hover);
    border-color: var(--kb-border);
  }

  .kb-nav-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .kb-nav-btn-active {
    background: color-mix(in srgb, var(--kb-accent, #3b82f6) 12%, transparent);
    border-color: color-mix(in srgb, var(--kb-accent, #3b82f6) 40%, transparent);
    color: var(--kb-accent, #3b82f6);
  }

  .kb-nav-btn-primary {
    color: var(--kb-accent, #3b82f6);
  }

  .kb-nav-btn-danger:not(:disabled) {
    color: var(--kb-danger, #ef4444);
  }

  .kb-nav-label {
    font-size: 0.7rem;
    font-weight: 500;
  }

  /* ── Separator ───────────────────────────────────────────────────────── */

  .kb-nav-sep {
    display: inline-block;
    width: 1px;
    height: 1rem;
    background: var(--kb-border);
    margin: 0 0.2rem;
    flex-shrink: 0;
    align-self: center;
  }

  /* ── Load more ───────────────────────────────────────────────────────── */

  .kb-nav-loadmore-wrap {
    position: relative;
  }

  .kb-nav-loadmore-btn {
    border-color: var(--kb-border-input);
    background: var(--kb-bg);
  }

  .kb-nav-overlay {
    position: fixed;
    inset: 0;
    z-index: 10;
  }

  .kb-nav-loadmore-menu {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    background: var(--kb-bg);
    border: 1px solid var(--kb-border);
    border-radius: 0.375rem;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
    min-width: 9rem;
    z-index: 11;
    overflow: hidden;
  }

  .kb-nav-menu-item {
    display: block;
    width: 100%;
    padding: 0.35rem 0.75rem;
    text-align: left;
    font-size: 0.75rem;
    color: var(--kb-text);
    background: none;
    border: none;
    cursor: pointer;
    transition: background 0.1s;
  }

  .kb-nav-menu-item:hover {
    background: var(--kb-surface-hover);
  }

  .kb-nav-menu-item:disabled {
    color: var(--kb-text-subtle);
    cursor: default;
    background: none;
  }

  .kb-nav-menu-sep {
    height: 1px;
    background: var(--kb-border);
    margin: 0.15rem 0;
  }

  /* ── Count & spinner ─────────────────────────────────────────────────── */

  .kb-nav-count {
    font-size: 0.68rem;
    color: var(--kb-text-subtle);
    white-space: nowrap;
  }

  .kb-nav-sel {
    color: var(--kb-accent, #3b82f6);
  }

  .kb-nav-spinner {
    width: 0.8rem;
    height: 0.8rem;
    border: 2px solid var(--kb-border);
    border-top-color: var(--kb-accent, #3b82f6);
    border-radius: 50%;
    animation: kb-spin 0.6s linear infinite;
    flex-shrink: 0;
  }

  @keyframes kb-spin { to { transform: rotate(360deg); } }
</style>
