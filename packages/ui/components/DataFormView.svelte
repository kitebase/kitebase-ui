<script lang="ts">
  /**
   * DataFormView.svelte — stack page that wraps DataForm for Add/Edit.
   *
   * Loads the form descriptor lazily from `get_page` (cached per formId),
   * then renders DataForm. Intended to be pushed onto the stack by DataView.
   *
   * A form on a table, opened by page id, is a **tree**, and this frame owns its
   * buffer: it reads the record and the collections the page declares with
   * `load_tree`, hands the root's values to DataForm, and writes everything back
   * with `save_tree` in one transaction.
   *
   * The page asked for is not always the page shown. A form that declares
   * `form_from` opens a record on the form its type names, resolved by the
   * server; one that declares `on_new` asks a step of fields before a new
   * record, runs its proposal, and goes on the form that names or the type
   * names. Back from that form returns to the step, and the draft starts over. Without collections the tree is one
   * node: one way to read and write a form, and the one the `$` keys of the tree
   * hooks travel on (a version, say). `db` is left to what is not a form page:
   * a descriptor built by the caller, a row handed in as data.
   *
   * Props:
   *   formId      string              e.g. 'book_form' — also the page id of the aggregate
   *   descriptor  FormDescriptor      a descriptor the caller built, instead of an id
   *   recordId    string|number|null  null = new record
   *   draft       DraftNode           a new aggregate with values and rows already in it
   *   origin      { row }             where "New" was given: the row the list was on
   *   title       string              shown in header bar
   *   onSaved     (savedData, {model}) => void  called after successful save with merged record (before pop); `model` is the form's table, none for a form saved by an endpoint
   */
  import { getContext, onDestroy } from 'svelte';
  import { _ } from '../i18n';
  import { stack as globalStack } from '$kitebase/stack/stack.svelte';
  import type { StackInstance } from '$kitebase/stack/stack.svelte';
  import { FRAMES, mayLeave } from '$kitebase/stack/unsaved';
  import { api } from '$kitebase/api/client';
  import { errorText } from '$kitebase/api/envelope';
  import DataForm from './DataForm.svelte';
  import PanelRenderer from './PanelRenderer.svelte';
  import PluginComponent from './PluginComponent.svelte';
  import { getPluginLoader } from '$kitebase/plugins/context';
  import { serverConfig } from '../api/serverConfig.svelte';
  import { callJudged, presentOutcome, FlowCancelled, FlowMerged, FlowRefused } from './flow';
  import { labelsOf, mergeMessage, resolveConflicts } from './conflict';
  import { applyResult } from './resultAction';
  import { resolveRecordTokens } from './record';
  import type { Flow } from '../api/types';
  import {
    collectionNodes, draftAggregate, loadedAggregate, mergeTrees, newAggregate, renumber, serialize,
    setValues,
    type Aggregate, type DraftNode, type RowPlace, type TreeNode,
  } from './aggregate';
  import type { FormDescriptor, LayoutNode } from './dataform.types';
  import { formKey, lifecycle, type FormRef } from '../lifecycle';
  import { msgbox } from './msgbox.svelte';

  const stack = getContext<StackInstance>('kb:stack') ?? globalStack;
  const frame = (getContext<string[]>(FRAMES) ?? []).slice(-1);

  let {
    formId = undefined,
    descriptor: givenDescriptor = undefined,
    recordId = null,
    data = undefined,
    defaults = undefined,
    draft = undefined,
    origin = undefined,
    buffer = undefined,
    hideFields = undefined,
    title = '',
    onSaved,
    onCancel,
  }: {
    formId?: string;
    /**
     * A descriptor built by the caller instead of fetched by id — a frame that
     * shows one face of a form it already has (relations.md §19.1). Mutually
     * exclusive with `formId`.
     */
    descriptor?: FormDescriptor;
    recordId?: string | number | null;
    data?: Record<string, unknown>;       // Step A: computed row, no DB
    defaults?: Record<string, unknown>;   // caller's initial values (create mode)
    /**
     * A new document the server prepared (a sheet, a duplicate): header and
     * rows, nothing written. The form opens on it as on any new record; a form
     * without collections takes its values as defaults.
     */
    draft?: DraftNode;
    /** Where "New" was given, for the proposal of `on_new`: the row the list was on. */
    origin?: { row?: Record<string, unknown> };
    /**
     * A node of someone else's buffer — this frame edits a row of a collection
     * rather than owning an aggregate. It reads and writes nothing: confirming
     * leaves the values in the node, and the caller decides what to do with it.
     */
    buffer?: { agg: Aggregate; node: TreeNode; place?: RowPlace };
    /** Fields the caller supplies, which this form must not draw (§17). */
    hideFields?: string[];
    title?: string;
    onSaved?: (savedData: Record<string, unknown>, meta: { model?: string }) => void;
    onCancel?: () => void;
  } = $props();

  let descriptor = $state<FormDescriptor | null>(null);
  /**
   * The page shown, which writes the tree: the one asked for, or the one the
   * record's type or the proposal of `on_new` resolved it to.
   */
  let pageId = $state<string | undefined>(undefined);
  /** The form asked for, kept to return to its step before a new record. */
  let asked: { descriptor: FormDescriptor; panels: SplitArea[] } | null = null;
  /** The step of `on_new`, while it is shown, and what was typed in it. */
  let step = $state<FormDescriptor | null>(null);
  let stepValues = $state<Record<string, unknown>>({});
  let stepError = $state<string | null>(null);
  let stepBusy = false;
  /** The split areas the page declares beside its form: the record's history, say. */
  let panels = $state<SplitArea[]>([]);
  let loadError  = $state<string | null>(null);
  /** The buffer, when this page is read and written as a tree. */
  let aggregate  = $state<Aggregate | null>(null);
  /** Known before the tree arrives, so the form waits instead of flashing empty. */
  let isTree = $state(false);

  /**
   * The form as the lifecycle names it: the root of a tree, once it is shown.
   * A row of someone else's buffer, or a form that writes no table, is not
   * one: the frames it opens and closes are what tells of its activity.
   */
  const key = formKey();
  let opened = false;
  function formRef(): FormRef {
    const root = aggregate!.root;
    return { key, page: pageId!, model: descriptor!.source!.model!,
             id: root.op === 'create' ? null : root.id };
  }
  let dirty = $state(false);
  function relay(name: string, data: unknown) {
    if (!opened) return;
    if (name === 'field_change') lifecycle.emit('form:change', formRef());
    else if (name === 'form_dirty') {
      dirty = (data as { dirty: boolean }).dirty;
      lifecycle.emit('form:dirty', { ...formRef(), dirty });
    }
  }

  /**
   * What the plugins mount on every form of a table (endpoint_db._plugin_areas),
   * on the root of a tree only. Each gets the form, the `$` keys the tree hooks
   * put on its root, and whether it is dirty; the rest it hears on `lifecycle`.
   */
  const pluginLoader = getPluginLoader();
  let topArea = $derived(isTree && aggregate && !buffer && pluginLoader
    ? serverConfig.formAreas.top ?? [] : []);
  let rootMeta = $derived(aggregate
    ? Object.fromEntries(Object.entries(aggregate.root).filter(([k]) => k.startsWith('$')))
    : {});
  // A form whose tree is gone (a render that failed) has nothing left to name:
  // closing it must not throw on top of the error that closed it.
  onDestroy(() => { if (opened && aggregate) lifecycle.emit('form:close', formRef()); });

  // Descriptor cache — shared across all DataFormView instances in the session.
  const _cache = new Map<string, FormDescriptor>();
  const _panels = new Map<string, SplitArea[]>();
  type SplitArea = { id: string; [key: string]: unknown };

  async function loadDescriptor() {
    if (givenDescriptor) {
      descriptor = givenDescriptor;
    } else if (!formId) {
      loadError = 'A form frame needs either a page id or a descriptor';
      return;
    } else if (_cache.has(formId)) {
      descriptor = _cache.get(formId)!;
      panels = _panels.get(formId) ?? [];
    } else {
      try {
        const res = await api.endpoint('get_page', { id: formId });
        if (res.status === 'success') {
          const page = res.data as Record<string, unknown>;
          const fd = (page.content ?? page) as FormDescriptor;
          _cache.set(formId, fd);
          _panels.set(formId, (page.panels ?? []) as SplitArea[]);
          descriptor = fd;
          panels = _panels.get(formId)!;
        } else {
          loadError = errorText(res, `Cannot load form ${formId}`);
          return;
        }
      } catch (e) {
        loadError = e instanceof Error ? e.message : String(e);
        return;
      }
    }
    pageId = formId;
    if (formId && descriptor && !buffer && data === undefined) {
      if (recordId != null && descriptor.form_from) {
        if (!await resolvePage({ id: formId, record: recordId })) return;
      } else if (recordId == null && !draft && descriptor.on_new) {
        asked = { descriptor, panels };
        if (descriptor.on_new.layout?.length) {
          step = stepDescriptor(descriptor);
          stepValues = { ...(defaults ?? {}) };
        } else {
          await startNew({ ...(defaults ?? {}) });
        }
        return;
      }
    }
    await loadAggregate();
  }

  /**
   * The form the server says a record goes on (`get_page` with `record` or
   * `values`): the one asked for, or the one its type names. False, with the
   * reason shown, when it cannot be opened.
   */
  async function resolvePage(params: Record<string, unknown>): Promise<boolean> {
    try {
      const res = await api.endpoint('get_page', params);
      if (res.status !== 'success') {
        loadError = errorText(res, `Cannot load form ${params.id}`);
        return false;
      }
      const page = res.data as Record<string, unknown>;
      descriptor = (page.content ?? page) as FormDescriptor;
      panels = (page.panels ?? []) as SplitArea[];
      pageId = (page.id as string | undefined) ?? (params.id as string);
      return true;
    } catch (e) {
      loadError = e instanceof Error ? e.message : String(e);
      return false;
    }
  }

  interface NewPatch {
    values?: Record<string, unknown>;
    rows?: Record<string, { values?: Record<string, unknown> }[]>;
    page?: string;
  }

  /**
   * A new record from the values of the step: the proposal of `on_new` fills
   * it and may name its form, else the type names it (`form_from`); then the
   * form opens on it, nothing written yet.
   */
  async function startNew(values: Record<string, unknown>) {
    if (stepBusy || !asked || !formId) return;
    stepBusy = true;
    stepError = null;
    try {
      const onNew = asked.descriptor.on_new ?? {};
      let tree: DraftNode = { values: { ...values } };
      let target: string | undefined;
      if (onNew.endpoint) {
        const res = await callJudged<NewPatch>(onNew.endpoint, {
          tree: { id: -1, values: { ...values }, children: {} },
          scope: origin?.row ? { row: origin.row } : {},
        }, title);
        if (res.cancelled) return;
        if (res.status !== 'success') {
          stepError = errorText(res, _('Error'));
          return;
        }
        const patch = res.data ?? {};
        tree = {
          values: { ...values, ...(patch.values ?? {}) },
          children: Object.fromEntries(Object.entries(patch.rows ?? {})
            .map(([cid, rows]) => [cid, rows.map((r) => ({ values: r.values ?? {} }))])),
        };
        target = patch.page;
        if (res.flow?.info?.length) await msgbox.alert(res.flow.info.join('\n'), title);
      }
      const resolved = target && target !== formId
        ? await resolvePage({ id: target })
        : asked.descriptor.form_from
          ? await resolvePage({ id: formId, values: tree.values })
          : true;
      if (!resolved) return;
      step = null;
      stepValues = values;
      isTree = true;
      aggregate = draftAggregate(pageId!, tree);
      opened = true;
      lifecycle.emit('form:open', formRef());
    } finally {
      stepBusy = false;
    }
  }

  /**
   * The step as a form of its own: the fields of `on_new`, on local values,
   * with the defaults of the form (a date on the operating date). Not the
   * form's `source.id`: the step reads no record.
   */
  function stepDescriptor(form: FormDescriptor): FormDescriptor {
    const source = form.source ?? {};
    return { type: 'form', layout: form.on_new!.layout!,
             source: { model: source.model, defaults: source.defaults } as FormDescriptor['source'] };
  }

  /** Back from the form of a new record to its step: the draft starts over. */
  function backToStep() {
    if (opened && aggregate) lifecycle.emit('form:close', formRef());
    opened = false;
    aggregate = null;
    descriptor = asked!.descriptor;
    panels = asked!.panels;
    pageId = formId;
    loadError = null;
    step = stepDescriptor(descriptor);
  }

  /** Read the tree, or open an empty one — when the page writes a table. */
  async function loadAggregate() {
    if (buffer || data !== undefined || !descriptor?.source?.model) {
      // A row frame (the node is the data, from the parent's buffer), a row
      // handed in, or a form saved by an endpoint: nothing to read as a tree.
      isTree = false;
      aggregate = null;
      return;
    }

    if (!pageId) {
      // The page id *is* the write contract: it is what tells the server which
      // collections may be written (relations.md §7). A descriptor built by the
      // caller writes its record with `db`, and one with collections cannot.
      isTree = false;
      aggregate = null;
      const layout = (descriptor.layout ?? []) as LayoutNode[];
      if (collectionNodes(layout).length > 0)
        loadError = 'A descriptor with collections cannot be written without a page id';
      return;
    }
    isTree = true;

    if (recordId === null || recordId === undefined) {
      // A new aggregate: DataForm still computes the create defaults, and they
      // reach the buffer as the draft it hands back.
      aggregate = draft ? draftAggregate(pageId, draft) : newAggregate(pageId);
      opened = true;
      lifecycle.emit('form:open', formRef());
      return;
    }

    try {
      const res = await api.endpoint('load_tree', { page: pageId, id: recordId });
      if (res.status === 'success') {
        aggregate = loadedAggregate(pageId, res.data as TreeNode);
        opened = true;
        lifecycle.emit('form:open', formRef());
      } else {
        loadError = errorText(res, `Cannot load record ${recordId}`);
      }
    } catch (e) {
      loadError = e instanceof Error ? e.message : String(e);
    }
  }

  // Keyed on what it fetches, like every other fetching effect: re-running is
  // harmless here only because of the cache above, and relying on that is
  // relying on an accident.
  let loadedKey: string | null = null;
  $effect(() => {
    const key = formId ?? '\0inline';
    if (key === loadedKey) return;
    loadedKey = key;
    loadDescriptor();
  });

  /**
   * Write the aggregate. Throws on refusal, which keeps the form dirty and shows
   * the reason — a tree that did not reach the database must not look saved.
   */
  async function saveAggregate(draft: Record<string, unknown>):
      Promise<{ values: Record<string, unknown>; flow?: Flow }> {
    const agg = aggregate!;
    setValues(agg.root, draft);
    const page = pageId!;
    // A collection with a sequence is numbered as it stands: rows added,
    // removed, sorted by a command or moved by hand all end up 1, 2, 3
    for (const spec of collectionNodes((descriptor?.layout ?? []) as LayoutNode[])) {
      if (typeof spec.sequence === 'string') renumber(agg.root, spec.id, spec.sequence);
    }

    // Judged: the rules of the root's table may ask before anything is written
    const res = await callJudged('save_tree', serialize(agg), title);
    if (res.cancelled) throw new FlowCancelled();
    if (res.status !== 'success') {
      // Someone saved first: the answer is the tree as it stands now
      const data = res.data as { root?: TreeNode | null; errors?: Record<string, string> } | undefined;
      if (res.error_type === 'Conflict' && data && 'root' in data) {
        if (!data.root) throw new FlowRefused(_('Someone else deleted this document meanwhile: it cannot be saved'));
        const merge = mergeTrees(agg.root, data.root);
        const labels = labelsOf(descriptor);
        await resolveConflicts(merge, labels);
        aggregate = { ...agg, root: merge.root };
        throw new FlowMerged(mergeMessage(merge, labels), { ...data.root.values }, { ...merge.root.values });
      }
      const errors = data?.errors;
      throw new FlowRefused(errorText(res, _('Error saving')), res.flow?.patch, errors);
    }

    // Re-read from the answer: the database holds defaults and stamps the buffer
    // never saw, and the temporary ids are keys now.
    const saved = res.data as { root: TreeNode };
    aggregate = loadedAggregate(page, saved.root);
    lifecycle.emit('form:saved', formRef());
    return { values: { ...aggregate.root.values }, flow: res.flow };
  }

  async function handleSave(savedData: Record<string, unknown>, flow?: Flow) {
    if (buffer) {
      // A confirm, not a save: the values stay in the node, and the row reaches
      // the database when the root of the aggregate is saved.
      setValues(buffer.node, savedData);
      onSaved?.(savedData, { model: descriptor?.source?.model });
      stack.pop();
      return;
    }
    const mode = (aggregate ? aggregate.root.op === 'create' : recordId == null) ? 'insert' : 'update';
    let saved = savedData;
    if (aggregate) ({ values: saved, flow } = await saveAggregate(savedData));
    onSaved?.(saved, { model: descriptor?.source?.model });
    stack.pop();
    // What the rules answered once the record was saved, lines then actions;
    // then what this form does after a save of this mode
    const ctx = { stack, title };
    await presentOutcome(flow, ctx);
    const reaction = descriptor?.on_saved?.[mode];
    if (reaction) {
      const params = resolveRecordTokens(reaction.params as Record<string, unknown> | undefined, saved);
      await applyResult({ status: 'success', data: { ...reaction, params } }, ctx);
    }
  }

  /** The arrow of the header; the form's own Cancel has already asked. */
  async function back() {
    if (await mayLeave(frame)) handleCancel();
  }

  function handleCancel() {
    if (asked?.descriptor.on_new?.layout?.length && aggregate?.root.op === 'create') {
      backToStep();
      return;
    }
    onCancel?.();
    stack.pop();
  }
</script>

<div class="kb-form-view">
  <!-- Header bar -->
  <div class="kb-form-view-header">
    <button
      class="kb-form-view-back"
      onclick={back}
      title={_('Back to list')}
      aria-label={_('Back')}
    >
      ←
    </button>
    {#if title}
      <h2 class="kb-form-view-title">{title}</h2>
    {/if}
  </div>

  {#if topArea.length}
    <div class="kb-form-view-area">
      {#each topArea as item (item.component)}
        <PluginComponent
          loader={pluginLoader!}
          componentId={item.component}
          {...item.props}
          form={formRef()}
          meta={rootMeta}
          {dirty}
        />
      {/each}
    </div>
  {/if}

  <!-- Body -->
  <div class="kb-form-view-body">
    {#if loadError}
      <div class="kb-form-view-error">{loadError}</div>
    {:else if step}
      <!-- The step before a new record: its fields, then the form they decide -->
      {#if stepError}
        <div class="kb-form-view-error">{stepError}</div>
      {/if}
      <DataForm
        view={step}
        data={stepValues}
        persist={false}
        submit="confirm"
        groupLabel={title || undefined}
        trapFocus
        onSave={(values) => { stepValues = values; return startNew(values); }}
        onCancel={handleCancel}
      />
    {:else if descriptor && (!isTree || aggregate)}
      {#snippet form(onEvent?: (name: string, data: unknown) => void)}
        <DataForm
          view={descriptor!}
          recordId={buffer ? (buffer.node.op === 'create' ? null : buffer.node.id) : recordId}
          data={data ?? (buffer ? buffer.node.values : (aggregate ? aggregate.root.values : undefined))}
          persist={!aggregate && !buffer}
          buffer={aggregate ? { agg: aggregate, node: aggregate.root } : buffer}
          hideFields={hideFields ?? []}
          groupLabel={title || undefined}
          submit={buffer ? 'confirm' : 'save'}
          trapFocus
          defaults={draft && !aggregate ? { ...(defaults ?? {}), ...(draft.values ?? {}) } : defaults}
          onSave={handleSave}
          onCancel={handleCancel}
          onEvent={(name, data) => { relay(name, data); onEvent?.(name, data); }}
        />
      {/snippet}
      <!-- A row of someone else's buffer is a form alone: the areas are the page's -->
      {#if panels.length && !buffer}
        <PanelRenderer panel={{ panels }} storageKey={pageId} main={form} />
      {:else}
        {@render form()}
      {/if}
    {:else}
      <div class="kb-form-view-loading">
        <div class="kb-form-view-spinner" aria-hidden="true"></div>
        {_('Loading…')}
      </div>
    {/if}
  </div>
</div>

<style>
  .kb-form-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--kb-bg);
  }

  .kb-form-view-header {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.4rem 0.75rem;
    border-bottom: 1px solid var(--kb-border);
    background: var(--kb-surface);
    flex-shrink: 0;
  }

  .kb-form-view-back {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    height: 1.75rem;
    border: none;
    background: none;
    border-radius: 0.25rem;
    color: var(--kb-text-subtle);
    cursor: pointer;
    font-size: 1rem;
    line-height: 1;
    transition: background 0.1s, color 0.1s;
  }

  .kb-form-view-back:hover {
    background: var(--kb-surface-hover);
    color: var(--kb-text);
  }

  .kb-form-view-title {
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--kb-text);
    margin: 0;
  }

  .kb-form-view-area {
    display: flex;
    flex-direction: column;
    flex-shrink: 0;
  }

  .kb-form-view-area:empty {
    display: none;
  }

  /* The form inside pads its own fields: the frame adds only a thin edge. */
  .kb-form-view-body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 0.5rem;
  }

  .kb-form-view-loading {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    height: 100%;
    color: var(--kb-text-subtle);
    font-size: 0.85rem;
  }

  .kb-form-view-spinner {
    width: 1rem;
    height: 1rem;
    border: 2px solid var(--kb-border);
    border-top-color: var(--kb-accent);
    border-radius: 50%;
    animation: kb-spin 0.6s linear infinite;
  }

  @keyframes kb-spin { to { transform: rotate(360deg); } }

  .kb-form-view-error {
    padding: 0.75rem;
    background: color-mix(in srgb, var(--kb-danger, #ef4444) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--kb-danger, #ef4444) 30%, transparent);
    border-radius: 0.375rem;
    color: var(--kb-danger, #ef4444);
    font-size: 0.8rem;
  }
</style>
