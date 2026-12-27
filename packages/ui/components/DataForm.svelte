<script lang="ts">
  /**
   * DataForm.svelte — descriptor-driven form.
   *
   * Step A — mode 4: local binding (source.data resolved by parent, passed as `data` prop).
   * Step B — mode 3: endpoint-driven (source.endpoint / save_endpoint).
   * Step C — modes 1+2: DB CRUD (source.model / source.id).
   *
   * Props:
   *   view          FormDescriptor     resolved form descriptor
   *   data          object             initial data (mode 4) or undefined (modes 1–3)
   *   trigger       object             trigger payload from PanelRenderer
   *   status        FormStatus         message shown in toolbar (parent-controlled)
   *   toolbarExtra  Snippet            custom content injected in the toolbar right area
   *   onEvent       fn                 unified event emitter (form_load, field_change, form_dirty, form_save, …)
   *   onSave        fn                 called after save in mode 4 (no backend call)
   *   onCancel      fn                 called after cancel / discard
   */
  import { onMount, tick, untrack } from 'svelte';
  import type { Snippet } from 'svelte';
  import { Check, X, Loader, Search } from '@lucide/svelte';
  import { getConfig } from '../config';
  import { api } from '../api/client';
  import { errorText } from '$kitebase/api/envelope';
  import WidgetText from './widgets/WidgetText.svelte';
  import WidgetSuggest from './widgets/WidgetSuggest.svelte';
  import WidgetTextarea from './widgets/WidgetTextarea.svelte';
  import WidgetMarkdown from './widgets/WidgetMarkdown.svelte';
  import WidgetNumber from './widgets/WidgetNumber.svelte';
  import { numberShape, numberWidthCh } from './widgets/number';
  import WidgetDate from './widgets/WidgetDate.svelte';
  import WidgetTime from './widgets/WidgetTime.svelte';
  import WidgetBoolean from './widgets/WidgetBoolean.svelte';
  import WidgetCombobox from './widgets/WidgetCombobox.svelte';
  import WidgetFKCombobox from './widgets/WidgetFKCombobox.svelte';
  import WidgetJson from './widgets/WidgetJson.svelte';
  import WidgetChecklist from './widgets/WidgetChecklist.svelte';
  import WidgetCodeSet from './widgets/WidgetCodeSet.svelte';
  import WidgetRefSet from './widgets/WidgetRefSet.svelte';
  import WidgetMedia from './widgets/WidgetMedia.svelte';
  import WidgetFiles from './widgets/WidgetFiles.svelte';
  import PluginComponent from './PluginComponent.svelte';
  import { getPluginLoader } from '$kitebase/plugins/context';
  import FieldHelp from './widgets/FieldHelp.svelte';
  import { openGuide } from './guide.svelte';
  import { _, _t } from '../i18n';
  import { serverConfig } from '../api/serverConfig.svelte';
  import { CONTEXT_TOKENS } from './contextTokens';
  import type { SchemaFieldInfo } from '../api/serverConfig.svelte';
  import CollectionView from './CollectionView.svelte';
  import DataFormView from './DataFormView.svelte';
  import { msgbox } from './msgbox.svelte';
  import { callJudged, FlowCancelled, FlowMerged, FlowRefused } from './flow';
  import { applyResult } from './resultAction';
  import { onChangeKey, onChangeParams, onChangePatch } from './onChange';
  import type { Flow } from '../api/types';
  import { resolveIcon } from './icons';
  import { buttonOf, buttonsRoom, fieldButtons } from './fieldButtons';
  import { popupKeys } from './widgets/widget.svelte';
  import { stack as globalStack } from '$kitebase/stack/stack.svelte';
  import type { StackInstance } from '$kitebase/stack/stack.svelte';
  import { getContext } from 'svelte';
  import { FRAMES, holdUnsaved } from '$kitebase/stack/unsaved';
  import {
    hasContent, isDirty, liveRows, snapshot, snapshotWithRow, applyRows,
    type Aggregate, type TreeNode, type RowPatch, type RowPlace,
  } from './aggregate';
  import { resolveRecordTokens } from './record';
  import { lookupFilters } from './lookup';
  import { holds, isShown, hiddenFields, type FormMode } from './conditions';
  import { isDateOnly, withTimeNow, plausibleYear } from './datetime';
  import type {
    FormDescriptor, FormField, FormStatus, FormPhase,
    LayoutNode, SectionNode, SectionField, FillerField, ColumnDef,
    LabelNode, TabsNode, RowNode, CollectionNode, ButtonNode, FieldButton, PluginNode,
  } from './dataform.types';

  // ── Props ──────────────────────────────────────────────────────────────────

  interface Props {
    view: FormDescriptor;
    data?: Record<string, unknown>;        // Step A: local data
    /**
     * false → the record is not this form's to write: whoever owns the aggregate
     * holds it in a buffer and saves the whole tree in one transaction. The form
     * reads its values from `data` and hands the draft back through `onSave`.
     * Everything else — create defaults, validation, events — is unchanged.
     */
    persist?: boolean;
    /**
     * The aggregate this form edits: the tree (for its id counter) and the node
     * the form's own fields belong to. Present whenever the page declares
     * collection nodes — they are drawn against `node`.
     */
    buffer?: { agg: Aggregate; node: TreeNode; place?: RowPlace };
    /** Fields the caller supplies and the form must not draw (§17). */
    hideFields?: string[];
    /**
     * What encloses this form — the title of its frame. A collection whose label
     * moved onto a tab, or onto the button that opened it, names its row frames
     * with it instead of with the table.
     */
    groupLabel?: string;
    /** `confirm` on an intermediate frame, `save` only at the root (§12). */
    submit?: 'save' | 'confirm';
    /**
     * The form is the page, as a dialog would be: Tab and Shift+Tab go round
     * its fields, grids and buttons instead of leaving for the menu or the
     * browser, and a click on an empty spot keeps the keys here. Off for a
     * form beside a list, which must let the keyboard reach the list.
     */
    trapFocus?: boolean;
    recordId?: number | string | null;     // Step C: DB record id (null = new record)
    defaults?: Record<string, unknown>;    // caller's initial values, create mode only
    trigger?: Record<string, unknown>;
    status?: FormStatus;
    toolbarExtra?: Snippet;
    onEvent?: (name: string, data: unknown) => void;
    /** `flow`: what the rules of the write had to say, for the frame to apply. */
    onSave?: (draft: Record<string, unknown>, flow?: Flow) => Promise<void> | void;
    onCancel?: () => void;
  }

  let {
    view,
    data = {},
    persist = true,
    buffer = undefined,
    hideFields = [],
    groupLabel = undefined,
    submit = 'save',
    trapFocus = false,
    recordId,
    defaults,
    trigger,
    status,
    toolbarExtra,
    onEvent,
    onSave,
    onCancel
  }: Props = $props();

  // Where a plugin widget (`widget: acl.access`) is found.
  const pluginLoader = getPluginLoader();

  // ── Schema resolution ─────────────────────────────────────────────────────

  const resolvedSchema = $derived.by((): Record<string, SchemaFieldInfo> | null => {
    const ds = view.data_schema;
    if (!ds) return null;
    return serverConfig.schemas[ds] ?? null;
  });

  // ── Layout engine helpers ──────────────────────────────────────────────────

  // Active tab index per tabs node (keyed by node.id or page labels joined).
  let tabStates = $state<Record<string, number>>({});

  // Recursively extract all FormFields from a layout tree (for validation + save).
  function extractLayoutFields(nodes: LayoutNode[]): FormField[] {
    const result: FormField[] = [];
    for (const node of nodes) {
      if ('name' in node) {
        result.push(node as FormField);
      } else if (node.type === 'section') {
        const sec = node as SectionNode;
        if (Array.isArray(sec.columns)) {
          for (const col of sec.columns as ColumnDef[]) {
            result.push(...col.fields.filter((f): f is SectionField => 'name' in f));
          }
        } else {
          result.push(...((sec as any).fields ?? []).filter((f: any) => 'name' in f));
        }
      } else if (node.type === 'row') {
        for (const col of (node as RowNode).children) {
          result.push(...extractLayoutFields(col.layout));
        }
      } else if (node.type === 'tabs') {
        for (const page of (node as TabsNode).pages) {
          result.push(...extractLayoutFields(page.layout));
        }
      }
      // hr, label, filler: no fields
    }
    return result;
  }

  // ── Mode detection (static — source config fixed at mount) ─────────────────
  // untrack: intentional — view.source is fixed at mount, not reactive.

  const isModelMode    = untrack(() => !!view.source?.model);
  const isEndpointMode = untrack(() => !isModelMode && !!view.source?.endpoint);
  const isAsyncMode    = isModelMode || isEndpointMode;

  // Does the form need to wait for a trigger before loading?
  const hasTriggerDeps = untrack(() => {
    if (isEndpointMode) {
      return Object.values(view.source?.pass ?? {}).some(
        (v) => typeof v === 'string' && (v as string).startsWith('$trigger.')
      );
    }
    // Model mode: trigger-driven if source.id references $trigger.*
    if (isModelMode) {
      const sid = view.source?.id;
      return typeof sid === 'string' && sid.startsWith('$trigger.');
    }
    return false;
  });

  // ── Internal state ─────────────────────────────────────────────────────────

  // Guard for the loadData $effect — plain (non-reactive) vars to detect genuine changes.
  // Svelte 5 sometimes re-runs $effects when parent components re-render even with
  // same prop values (e.g. via spread props in a keyed #each). This guard prevents
  // spurious loadData() calls when trigger/recordId haven't actually changed.
  let _seenTrigger: typeof trigger = undefined as any;
  let _seenRecordId: typeof recordId = undefined as any;
  let _neverLoaded = true;

  // Tokens the client can resolve from context (contextTokens.ts). Anything
  // else is server territory and must be `deferred`.

  // Local mode (Step A): capture at mount via untrack the values the form is
  // handed, in the order of a new record: the descriptor's `source.defaults`,
  // then `defaults` (a draft the server prepared, open_form), then `data`.
  // Async modes (B/C): start empty — loadData() fills original/draft.
  function localStart(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    applyDefaults(out, view.source?.defaults as Record<string, unknown> | undefined);
    return { ...out, ...(defaults ?? {}), ...data };
  }
  let original = $state<Record<string, unknown>>(isAsyncMode ? {} : untrack(localStart));
  let draft = $state<Record<string, unknown>>(isAsyncMode ? {} : untrack(localStart));
  let errors = $state<Record<string, string>>({});
  let saving = $state(false);
  let loading = $state(false);
  let internalStatus = $state<FormStatus | undefined>(undefined);

  // ── Derived ────────────────────────────────────────────────────────────────

  let policy = $derived(view.policy ?? {});
  // A form is drawn to be filled in: the read-only one — a detail split beside a
  // list — is the rarer case, and it is the one that deserves the word. Saying
  // nothing used to mean a page with no buttons and no editable field, which is
  // indistinguishable from a broken one.
  let isEditable = $derived(policy.editable !== false);
  // A field's help under it, always, instead of behind its "?" (help_display).
  const helpInline = $derived(view.help_display === 'inline');

  // Columns the model declares `editable: false`. The model says what can be
  // edited at all; a descriptor can only restrict that, never widen it.
  let lockedColumns = $derived.by(() => {
    const model = view.source?.model;
    const table = model ? serverConfig.tables[model] : undefined;
    return new Set((table?.columns ?? []).filter((c) => c.editable === false).map((c) => c.name));
  });

  // The key of a record that exists: typed on insert when the database does not
  // assign it, never changed afterwards, since other rows refer to it.
  let lockedKey = $derived.by(() => {
    const id = resolveRecordId();
    if (id === null || id === undefined) return new Set<string>();
    return new Set(serverConfig.tables[view.source?.model ?? '']?.pk_fields ?? []);
  });

  // Columns the server never sends back (a password): what was typed must not
  // stay on screen after saving, nor go out again with the next save.
  let secretColumns = $derived.by(() => {
    const model = view.source?.model;
    const table = model ? serverConfig.tables[model] : undefined;
    return (table?.columns ?? []).filter((c) => c.secret).map((c) => c.name);
  });

  // The media columns (Image, File, Files) of the model: their widgets
  // upload, and need the column's kind and limits, the table and the record's id.
  let mediaColumns = $derived.by(() => {
    const model = view.source?.model;
    const table = model ? serverConfig.tables[model] : undefined;
    return new Map((table?.columns ?? [])
      .filter((c) => c.media === 'image' || c.media === 'file' || c.media === 'files')
      .map((c) => [c.name, c]));
  });

  // The id an upload is allocated under: the one the form was opened on, or
  // the one the first save gave a new record.
  let mediaRecordId = $derived.by(() => {
    const id = resolveRecordId();
    if (id !== null && id !== undefined) return id;
    const pk = serverConfig.tables[view.source?.model ?? '']?.pk_fields?.[0];
    return pk ? (draft[pk] as number | string | null | undefined) : undefined;
  });

  // All leaf FormFields — from layout tree or legacy flat list.
  // A hidden field is not merely invisible: it is not the form's business at all,
  // so it is out of validation and out of the payload too.
  let flatFields = $derived(
    (view.layout
      ? extractLayoutFields(view.layout as LayoutNode[])
      : (view.fields ?? []).filter((f): f is FormField => 'name' in f)
    ).filter((f) => !hideFields.includes(f.name))
  );

  // Fields of the form and not of the record (`transient`): never saved.
  let transientFields = $derived(new Set(flatFields.filter((f) => f.transient).map((f) => f.name)));

  /** The draft as a save sends it: without the fields only the form has. */
  function savedValues(): Record<string, unknown> {
    return Object.fromEntries(Object.entries(draft).filter(([k]) => !transientFields.has(k)));
  }

  // insert or edit, which `readonly_if: { mode: edit }` reads: a record that
  // exists has its id, the one it was opened on or the one its first save gave
  let formMode = $derived<FormMode>(
    mediaRecordId === null || mediaRecordId === undefined ? 'insert' : 'edit');
  let conditionContext = $derived({ record: draft, mode: formMode });

  // The fields `visible_if` hides now, by themselves or by a node they sit in
  // (conditions.ts): out of sight and out of the validation, still in the draft
  let hiddenByConditions = $derived(
    hiddenFields((view.layout ?? []) as LayoutNode[], conditionContext));

  const isFieldHidden = (name: string) =>
    hideFields.includes(name) || hiddenByConditions.has(name);
  const isRequired = (field: FormField) =>
    field.required === true || holds(field.required_if, conditionContext);
  const isReadonlyByCondition = (field: FormField) => holds(field.readonly_if, conditionContext);
  const isFieldReadonly = (field: FormField) => !isEditable || field.readonly === true
    || lockedColumns.has(field.name) || lockedKey.has(field.name) || isReadonlyByCondition(field);

  // Group fields by same_row: a field with same_row:true joins the previous group.
  let fieldGroups = $derived(groupFields(flatFields));

  // dirty: JSON comparison — $state proxy reads all props correctly.
  // The buffer counts too: confirming a grandchild must leave the root dirty, or
  // one closes the whole thing convinced nothing was changed (§12).
  let changed = $derived(JSON.stringify(draft) !== JSON.stringify(original));
  let dirty = $derived(
    changed || (buffer ? isDirty(buffer.node) : false)
  );
  // What leaving would lose: an untouched new record is dirty, and loses nothing.
  let unsaved = $derived(changed || (buffer ? hasContent(buffer.node) : false));

  // Its turns, for whoever holds the form: the first change, and clean again
  let wasDirty = false;
  $effect(() => {
    const now = dirty;
    if (now === wasDirty) return;
    wasDirty = now;
    untrack(() => onEvent?.('form_dirty', { dirty: now }));
  });

  // Asked when the frame is left by another way than Cancel. The parameters of a
  // panel are a form too, with nothing to save and nothing to lose.
  const frames = getContext<string[]>(FRAMES) ?? [];
  onMount(() => holdUnsaved(frames, () =>
    unsaved && isEditable && (!persist || isModelMode || !!view.source?.save_endpoint)));

  // Trigger not yet arrived for a trigger-dependent async form
  let waitingForTrigger = $derived(isAsyncMode && hasTriggerDeps && trigger === undefined);

  // Show toolbar when editable or when there's any status/extra content
  let showToolbar = $derived(isEditable || !!status || !!internalStatus || !!toolbarExtra);

  // ── Field grouping ─────────────────────────────────────────────────────────

  function groupFields(fields: FormField[]): FormField[][] {
    const groups: FormField[][] = [];
    for (const field of fields) {
      if (field.same_row && groups.length > 0) {
        groups[groups.length - 1].push(field);
      } else {
        groups.push([field]);
      }
    }
    return groups;
  }

  /**
   * The width of a field: the one the form gives, or for a number the room its
   * digits need (widgets/number.ts), so a price does not stretch across the
   * line. Nothing for the others: they share the line.
   */
  function widthOf(field: FormField): string | number | undefined {
    if (field.width != null) return field.width;
    if (resolveWidget(field) !== 'number') return undefined;
    const digits = `${numberWidthCh(numberShape(field))}ch`;
    const buttons = fieldButtons(field, 'number', false).length;
    return buttons ? `calc(${digits} + ${buttonsRoom(buttons)})` : digits;
  }

  // CSS style for a field in a multi-field row
  function fieldWidthStyle(field: FormField): string {
    const w = widthOf(field);
    if (w == null) return 'flex: 1 1 0; min-width: 0';
    if (typeof w === 'number') return `width: ${w}px; flex: none`;
    return `width: ${w}; flex: none`;
  }

  /**
   * CSS style for a field inside a layout column, where fields flow and wrap.
   *
   * No width takes an equal share of what is left on the line. A percentage is a
   * share of the line, and the line also carries the gaps between the fields:
   * one gap is taken out of each share, so widths that add up to 100% stay on
   * one line instead of dropping the last field onto the next one — the author
   * does the arithmetic that reads right, and the engine does not undo it.
   * An absolute width is left alone: it was asked for exactly.
   */
  function columnFieldFlex(w: string | number | undefined): string {
    if (w == null) return 'flex: 1 1 0';
    const width = typeof w === 'number' ? `${w}px` : String(w).trim();
    return width.endsWith('%')
      ? `flex: 0 0 calc(${width} - var(--kb-form-gap, 1rem))`
      : `flex: 0 0 ${width}`;
  }

  // ── Widget resolution ──────────────────────────────────────────────────────

  function resolveWidget(field: FormField): string {
    const w = baseWidget(field);
    // Money and percentages are numbers: the widget reads which from the field
    return w === 'currency' || w === 'percent' ? 'number' : w;
  }

  function baseWidget(field: FormField): string {
    if (field.widget) return field.widget as string;
    if (field.foreign_key) return 'fk';
    if (mediaColumns.has(field.name)) return mediaColumns.get(field.name)!.media === 'files' ? 'files' : 'media';
    // Declared choices are a pick list whatever the type: a String with choices
    // is not free text.
    if (field.choices && field.choices.length > 0) return 'combobox';
    // Free text with suggestions: still text, with values offered while typing
    if (field.suggest) return 'suggest';

    const schemaField = resolvedSchema?.[field.name];
    const effectiveType = (schemaField?.type ?? field.type) as string | undefined;

    if (effectiveType) {
      const w = serverConfig.resolveWidget(effectiveType);
      if (w) return w;
    }

    // Legacy fallback for inline type strings not in the registry
    const t = (effectiveType ?? '').toLowerCase();
    if (t === 'bool' || t === 'boolean') return 'boolean';
    if (t === 'date') return 'date';
    if (t === 'datetime') return 'datetime';
    if (t === 'time') return 'time';
    if (t === 'longstr' || t === 'text') return 'textarea';
    if (t === 'int' || t === 'float' || t === 'decimal' || t === 'number') return 'number';
    return 'text';
  }

  /** The widget of the column's own type, whatever the field declares: a
   *  `time` widget on a DateTime column hands back an instant. */
  function typeWidget(field: FormField): string | undefined {
    const type = (resolvedSchema?.[field.name]?.type ?? field.type) as string | undefined;
    return type ? (serverConfig.resolveWidget(type) ?? type.toLowerCase()) : undefined;
  }

  // ── Field help ─────────────────────────────────────────────────────────────
  // One open at a time, by field name. F1 on a field opens its help, as in
  // every desktop program; the keys of whatever widget the field has bubble
  // up to its container, so no widget needs to know.

  let helpOpen = $state<string | null>(null);

  // How the guide names a field: `Model.column`, or the field alone in a form
  // without a model, where the guide opens on the form.
  function guideFocus(field: FormField): string | undefined {
    const model = view.source?.model;
    return model ? `${model}.${field.name}` : undefined;
  }

  function fieldKeys(e: KeyboardEvent, field: FormField) {
    if (e.key === 'F1' && field.help && !helpInline) {
      e.preventDefault();
      helpOpen = helpOpen === field.name ? null : field.name;
    } else if (e.key === 'F1') {
      // Nothing quick to say here: the guide, open on this field
      e.preventDefault();
      openGuide(guideFocus(field));
    } else if (e.key === 'Escape' && helpOpen === field.name) {
      // An open help takes the key, as an open drop-down does: closing it is
      // not cancelling the form.
      e.preventDefault();
      e.stopPropagation();
      helpOpen = null;
    } else if (!e.defaultPrevented) {
      const [first] = buttonsOf(field);
      if (first) popupKeys(e, { open: () => void runFieldButton(field, first) });
    }
  }

  // ── Patch + validation ─────────────────────────────────────────────────────

  // The fields the person has written in. Leaving a field untouched says
  // nothing: a required one left empty is told when the form is saved, not
  // when the focus merely passes through it (a dialog moving the focus, Tab).
  const edited = new Set<string>();

  const isBlank = (v: unknown) => v === undefined || v === null || v === '';

  function patch(name: string, value: unknown, byPerson = true) {
    // An empty field left empty is no edit: a widget that writes null on blur
    // must neither raise "required" nor make an untouched form look changed.
    if (isBlank(value) && isBlank(draft[name])) return;
    draft[name] = value;
    // A value the server answered (`on_change`) is not the person's: a
    // required field it empties is told on save, like one never touched
    if (byPerson) edited.add(name);
    onEvent?.('field_change', { field: name, value, record: { ...draft } });
  }

  function leaveField(name: string) {
    if (edited.has(name) || name in errors) validateField(name);
    runOnChange(name);
  }

  // ── on_change: the server recomputes other fields (onChange.ts) ───────────
  // Leaving a field with a value it has not asked about yet; the answer of an
  // older call that arrives after a newer one is dropped.
  const onChangeAsked = new Map<string, string>();
  let onChangeSeq = 0;

  async function runOnChange(name: string) {
    const field = flatFields.find((f) => f.name === name);
    const onChange = field?.on_change;
    if (!onChange || !edited.has(name) || name in errors) return;
    const key = onChangeKey(draft[name]);
    if (onChangeAsked.get(name) === key) return;
    onChangeAsked.set(name, key);
    const seq = ++onChangeSeq;
    const res = await api.endpoint(onChange.endpoint, onChangeParams(name, onChange, draft));
    if (seq !== onChangeSeq) return;
    if (res.status !== 'success') {
      internalStatus = { message: errorText(res, _('Error')), type: 'error' };
      return;
    }
    for (const [target, value] of Object.entries(onChangePatch(onChange, res.data))) {
      patch(target, value, false);
      if (target in errors) validateField(target);
    }
  }

  // What a widget holds that is not a value yet (JSON that does not parse):
  // the widget says so, and the field stays in error until it is corrected.
  let widgetErrors = $state<Record<string, string>>({});

  function widgetInvalid(name: string, message: string | null) {
    if (message) widgetErrors[name] = message;
    else if (name in widgetErrors) {
      const { [name]: _dropped, ...rest } = widgetErrors;
      widgetErrors = rest;
    }
  }

  function validateField(name: string): boolean {
    const field = flatFields.find((f) => f.name === name);
    if (!field) return true;
    if (hiddenByConditions.has(name)) {
      const { [name]: _hidden, ...others } = errors;
      errors = others;
      return true;
    }

    if (widgetErrors[name]) {
      errors[name] = widgetErrors[name];
      return false;
    }

    const value = draft[name];
    const isEmpty = value === null || value === undefined || value === '';

    if (isRequired(field) && isEmpty) {
      errors[name] = `${field.label ?? field.name} ${_('is required')}`;
      return false;
    }

    const wt = resolveWidget(field);
    if (wt === 'number' && !isEmpty && isNaN(Number(value))) {
      errors[name] = _('Invalid numeric value');
      return false;
    }
    if ((wt === 'date' || wt === 'datetime') && !isEmpty && !plausibleYear(value)) {
      errors[name] = _('Implausible year');
      return false;
    }

    const { [name]: _dropped, ...rest } = errors;
    errors = rest;
    return true;
  }

  function validateAll(): boolean {
    let valid = true;
    for (const field of flatFields) {
      if (!validateField(field.name)) valid = false;
    }
    return valid;
  }

  // ── Async load/save (Step B: endpoint, Step C: model) ─────────────────────

  function resolvePass(pass: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(
      Object.entries(pass).map(([k, v]) => {
        if (typeof v === 'string' && v.startsWith('$trigger.')) {
          return [k, trigger?.[v.slice('$trigger.'.length)]];
        }
        return [k, v];
      })
    );
  }

  // Resolve the record ID for Step C (prop, trigger, or descriptor literal)
  function resolveRecordId(): number | string | null | undefined {
    if (recordId !== undefined) return recordId; // explicit prop wins
    const sid = view.source?.id;
    if (typeof sid === 'string' && sid.startsWith('$trigger.')) {
      return trigger?.[sid.slice('$trigger.'.length)] as number | string | undefined;
    }
    return sid as number | string | null | undefined;
  }

  // ── Create-mode defaults (init event → set-value) ──────────────────────────
  //
  // Field defaults come from the table schema (per-column default/deferred),
  // overlaid by the descriptor's explicit source.defaults (author wins).
  // Per the form model, three cases per field:
  //   • deferred     → not prefilled (server fills at save; e.g. timestamps)
  //   • "$token"     → resolved from the local context registry (e.g. $op_date)
  //   • direct value → used as-is
  // An unknown "$token" on a non-deferred field is a config error: log + leave
  // empty (never guess, never call an endpoint here).

  function resolveToken(raw: string): { set: boolean; value?: unknown } {
    const getter = CONTEXT_TOKENS[raw.slice(1)];
    if (!getter) {
      console.error(`[DataForm] Unknown context default "${raw}" on a non-deferred field — leaving empty. Mark it deferred or register the token.`);
      return { set: false };
    }
    const v = getter();
    return v == null ? { set: false } : { set: true, value: v };
  }

  function computeCreateDefaults(src: FormDescriptor['source']): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    // 1) schema column defaults (model mode)
    const table = src?.model ? serverConfig.tables[src.model] : undefined;
    for (const col of table?.columns ?? []) {
      if (col.deferred) continue;                         // filled at save
      const raw = col.default;
      if (typeof raw === 'string') {
        if (raw.startsWith('$')) {
          const r = resolveToken(raw);
          if (r.set) out[col.name] = r.value;
        }
        // Non-$ string defaults are still codegen expressions ("'A'",
        // "datetime.now"), not clean values — skip until value/select handling.
      } else if (raw != null) {
        out[col.name] = raw;                              // scalar (bool/number)
      }
    }
    // 2) descriptor defaults, then 3) the caller's — from the least to the most
    // aware of the context: the column knows nothing about it, the form knows
    // the record, the view that opened the form knows why it is being added.
    applyDefaults(out, src?.defaults as Record<string, unknown> | undefined);
    applyDefaults(out, defaults);

    // A date given to a datetime (`$op_date` on `inizio`) is the day: the time
    // is the one it is now, so the user corrects minutes instead of typing hours.
    for (const [k, v] of Object.entries(out)) {
      if (!isDateOnly(v)) continue;
      const field = flatFields.find((f) => f.name === k);
      if (field && resolveWidget(field) === 'datetime') out[k] = withTimeNow(v);
    }
    return out;
  }

  // Author values: resolve $-tokens, keep literals as they are.
  function applyDefaults(out: Record<string, unknown>, map: Record<string, unknown> | undefined) {
    for (const [k, v] of Object.entries(map ?? {})) {
      if (typeof v === 'string' && v.startsWith('$')) {
        const r = resolveToken(v);
        if (r.set) out[k] = r.value;
      } else {
        out[k] = v;
      }
    }
  }

  async function loadData() {
    const src = view.source;
    loading = true;
    internalStatus = undefined;
    try {
      let res;
      if (isModelMode) {
        const id = resolveRecordId();
        if (id === null || id === undefined) {
          // Create mode: initialize with defaults, no load. A form that does not
          // own the record starts from the values it was handed — whoever owns it
          // computed the defaults already, and recomputing over them would undo
          // what the user has typed.
          const computed = computeCreateDefaults(src);
          const initial = persist ? computed : { ...computed, ...data };
          original = { ...initial };
          draft = { ...initial };
          errors = {};
          onEvent?.('form_new', { ...initial });
          return;
        }
        if (!persist) {
          // The frame above owns the record and has already read it — as part of
          // a tree, in one query per collection. Asking again would be a second
          // read of the same row, and a second answer to the same question.
          original = { ...data };
          draft = { ...original };
          errors = {};
          onEvent?.('form_load', { ...original });
          return;
        }
        res = await api.endpoint('db', { table: src!.model, method: 'get', id });
      } else {
        // Step B: endpoint-driven
        res = await api.endpoint(src!.endpoint!, resolvePass(src?.pass ?? {}));
      }
      if (res.status === 'success') {
        original = { ...(res.data as Record<string, unknown>) };
        draft = { ...original };
        errors = {};
        onEvent?.('form_load', { ...original });
      } else {
        internalStatus = { message: errorText(res, _('Error loading data')), type: 'error' };
      }
    } finally {
      loading = false;
      await tick();
      focusFirstField();
    }
  }

  // Reload when trigger or recordId genuinely changes.
  // - untrack(loadData): prevents accidental tracking of view.source etc.
  // - plain-var guard: prevents spurious re-runs when Svelte 5 re-sets props to same value
  //   (happens when parent StackContainer re-renders via spread {…page.props})
  $effect(() => {
    const _trigger = trigger;   // track trigger
    const _rid = recordId;      // track recordId
    void _rid;
    if (!isAsyncMode) return;
    if (hasTriggerDeps && _trigger === undefined) return;
    if (!_neverLoaded && _trigger === _seenTrigger && _rid === _seenRecordId) return;
    _seenTrigger = _trigger;
    _seenRecordId = _rid;
    _neverLoaded = false;
    untrack(() => loadData());
  });

  // ── Buttons: a face of this buffer, or an endpoint ─────────────────────────
  //
  // A button never reaches another record: what it opens belongs to the record
  // this form is editing, so the frame writes where this form writes and the save
  // stays at the root (relations.md §19.1). Two shapes of the same gesture —
  // a collection node inline, or a form descriptor by id — and a third that is
  // not a gesture on data at all: an endpoint.

  const stack = getContext<StackInstance>('kb:stack') ?? globalStack;

  /** Keys a button frame changed: they are part of the record, so they must ship. */
  let frameFields = $state<string[]>([]);

  /** Which button is waiting for its endpoint — the click is not repeatable. */
  let busyButton = $state<string | null>(null);

  const buttonKey = (node: ButtonNode) => node.id ?? node.label;

  /**
   * The count beside a label. Free: the rows are in the buffer already, which is
   * also its limit — a collection that is not buffered would need a query, and
   * that is a different decision (relations.md §15).
   */
  function countOf(count: boolean | string | undefined, fallback?: string): number | null {
    if (!count || !buffer) return null;
    const cid = count === true ? fallback : String(count);
    if (!cid) return null;
    return liveRows(buffer.node, cid).length;
  }

  function buttonCount(node: ButtonNode): number | null {
    const opens = node.opens;
    const cid = opens && opens.type === 'collection' ? (opens as CollectionNode).id : undefined;
    return countOf(node.count, cid);
  }

  /**
   * The descriptor of a frame that shows one collection and nothing else.
   *
   * No `source`: the frame edits no record of its own, which puts DataForm in its
   * local mode and keeps it from asking the database for something it was handed.
   * The grid takes the whole frame — inline it is a band in a form, here it is the
   * page.
   */
  function collectionFrame(node: CollectionNode): FormDescriptor {
    return {
      type: 'form',
      layout: [{ ...node, height: 'fill' } as CollectionNode],
      policy: { editable: isEditable, button_style: 'label' },
      actions: { toolbar: ['save', 'cancel'] },
    };
  }

  function openButton(node: ButtonNode) {
    if (node.endpoint && node.proposal) {
      void runButtonProposal(node);
      return;
    }
    if (node.endpoint) {
      runEndpoint(node);
      return;
    }
    const opens = node.opens;
    if (!opens) {
      console.error(`[DataForm] Button "${node.label}" neither opens anything nor names an endpoint.`);
      return;
    }
    if (opens.type === 'collection' && !buffer) {
      console.error(`[DataForm] Button "${node.label}" opens a collection, but this form holds no buffer.`);
      return;
    }

    // What the frame edits is the *draft*, not the loaded record: a value typed
    // here and not yet saved is what the other face must show.
    const before = { ...draft };

    stack.push(DataFormView, {
      formId: opens.type === 'form' ? (opens.page as string) : undefined,
      descriptor: opens.type === 'collection' ? collectionFrame(opens as CollectionNode) : undefined,
      title: node.label,
      // Without the `transient` fields: the other face does not know them as such,
      // and would confirm them into the record
      data: savedValues(),
      buffer,
      onSaved: (values: Record<string, unknown>) => {
        // Only what moved: the frame hands back the whole record it was given,
        // and merging all of it would make every key look edited.
        for (const [key, value] of Object.entries(values)) {
          if (value === before[key]) continue;
          draft[key] = value;
          if (!frameFields.includes(key)) frameFields.push(key);
        }
      },
    });
  }

  async function runEndpoint(node: ButtonNode) {
    const key = buttonKey(node);
    if (busyButton) return;
    busyButton = key;
    internalStatus = undefined;
    try {
      const res = await api.endpoint(node.endpoint!, resolveRecordTokens(node.pass, draft));
      const body = (res.data ?? {}) as Record<string, unknown>;
      if (res.status === 'success' && !body.action && !body.detail) {
        // A report in one line: the form's status line, not a box to close
        internalStatus = { message: res.message ?? _('Done'), type: 'success' };
      } else {
        // A refusal, or an answer that does more than report: the vocabulary of
        // every other caller of an operation (resultAction.ts). No reload: the
        // form may hold changes not saved yet.
        await applyResult(res, { title: node.label, stack });
      }
    } finally {
      busyButton = null;
    }
  }

  /**
   * A button that proposes: on the document as this form holds it. In a row's
   * frame the document is the whole tree, this row typed in its place and
   * named `current`; what the patch says of the row comes back into the draft,
   * and the row is confirmed as usual.
   */
  async function runButtonProposal(node: ButtonNode) {
    const place = buffer?.place;
    if (!buffer || !place) {
      await runProposal(node.endpoint!, undefined, node.label);
      return;
    }
    const key = buttonKey(node);
    if (busyButton) return;
    busyButton = key;
    internalStatus = undefined;
    try {
      const row = buffer.node;
      const tree = snapshotWithRow(buffer.agg.root, place, row, draft);
      const res = await callJudged<ProposalPatch>(node.endpoint!,
        { tree, scope: { collection: place.collection, current: row.id } }, node.label);
      if (res.cancelled) return;
      if (res.status !== 'success') {
        internalStatus = { message: errorText(res, _('Error')), type: 'error' };
        return;
      }
      const mine = res.data?.rows?.[place.collection]?.find((r) => r.id === row.id);
      if (mine) {
        for (const [name, value] of Object.entries(mine.values)) {
          if (name in draft || flatFields.some((f) => f.name === name)) patch(name, value);
          else draft[name] = value;
        }
      }
      if (res.flow?.info?.length) await msgbox.alert(res.flow.info.join('\n'), node.label);
    } finally {
      busyButton = null;
    }
  }

  // ── Buttons inside a field ─────────────────────────────────────────────────

  function buttonsOf(field: FormField): FieldButton[] {
    return fieldButtons(field, resolveWidget(field), isFieldReadonly(field));
  }

  /** The button of a field that is waiting for its answer, `field.button`. */
  let busyField = $state<string | null>(null);

  async function runFieldButton(field: FormField, button: FieldButton) {
    if (busyField || busyButton || stepping) return;
    const node = buttonOf(field, button);
    // Out of the field and back in: what is typed is settled first, and the
    // widget then shows a value that comes from outside.
    const input = document.activeElement?.closest(`[id="field-${field.name}"]`)
      ? document.activeElement as HTMLElement : null;
    input?.blur();
    input?.focus();
    busyField = node.id!;
    try {
      await (button.proposal ? runButtonProposal(node) : runEndpoint(node));
    } finally {
      busyField = null;
    }
  }

  // ── Phases ─────────────────────────────────────────────────────────────────
  // A form in steps draws the top nodes of its layout one phase at a time, and
  // always opens on the first: new or not, the header is where a document is
  // read and judged. The steps already taken shrink into a bar above, which
  // leads back to them. The primary action leaves the phase; only the last saves.

  let phases = $derived((view.phases ?? []) as FormPhase[]);
  let phaseIdx = $state(0);
  let phase = $derived(phases[phaseIdx] as FormPhase | undefined);
  let onLastPhase = $derived(phaseIdx >= phases.length - 1);
  let stepping = $state(false);

  function phaseNodes(p: FormPhase): LayoutNode[] {
    const ids = new Set(p.nodes);
    return ((view.layout ?? []) as LayoutNode[])
      .filter((n) => typeof (n as { id?: unknown }).id === 'string' && ids.has((n as { id: string }).id));
  }

  // ── height: fill ──────────────────────────────────────────────────────────
  // A node at the top that fills takes the height the form has left; the field
  // area becomes a column for it, and scrolls again when the window is too low
  // to give it a band.
  let layoutFills = $derived(
    ((phase ? phaseNodes(phase) : (view.layout ?? [])) as LayoutNode[])
      .some((n) => (n as { height?: unknown }).height === 'fill'));

  /** The nodes of a page that fills: its collections fill it in turn. */
  function filling(nodes: LayoutNode[]): LayoutNode[] {
    return nodes.map((n) => n.type === 'collection' && !(n as CollectionNode).height
      ? { ...n, height: 'fill' } as LayoutNode : n);
  }

  function phaseFields(p: FormPhase): FormField[] {
    return extractLayoutFields(phaseNodes(p)).filter((f) => !hideFields.includes(f.name));
  }

  async function enterPhase(index: number) {
    phaseIdx = index;
    internalStatus = undefined;
    await tick();
    focusFirstField();
  }

  /**
   * Leave the phase forward. Its fields first, then its judge, if it has one: the
   * document as it stands goes to the server, which asks, refuses or answers
   * with what to change, header and rows. Nothing is written here; the save is.
   */
  async function nextPhase() {
    const current = phase;
    if (!current || stepping) return;
    let valid = true;
    for (const f of phaseFields(current)) if (!validateField(f.name)) valid = false;
    if (!valid) { focusFirstError(); return; }

    const endpoint = current.next?.endpoint;
    // A question answered no, or a refusal: the phase stays
    if (endpoint && !(await runProposal(endpoint))) return;
    await enterPhase(phaseIdx + 1);
  }

  /**
   * Ask the server what to change in the document as it stands: the step out of
   * a phase, a command on the rows (with `scope`, where it was given). The
   * answer is a patch of the draft, header and rows; nothing is written. False
   * when nothing was applied: a question answered no, or a refusal.
   */
  async function runProposal(endpoint: string, scope?: Record<string, unknown>,
                             title: string | undefined = groupLabel): Promise<boolean> {
    if (stepping) return false;
    stepping = true;
    internalStatus = undefined;
    try {
      const tree = buffer
        ? snapshot(buffer.node, draft)
        : { id: resolveRecordId() ?? -1, values: { ...draft }, children: {} };
      const res = await callJudged<ProposalPatch>(endpoint, scope ? { tree, scope } : { tree }, title);
      if (res.cancelled) return false;
      if (res.status !== 'success') {
        if (res.flow?.patch) draft = { ...draft, ...res.flow.patch };
        // Back where the problem is, when the judge says where
        const at = phases.findIndex((p) => p.id === res.flow?.phase);
        if (at >= 0 && at !== phaseIdx) await enterPhase(at);
        internalStatus = { message: errorText(res, _('Error')), type: 'error' };
        return false;
      }
      applyProposal(res.data);
      if (res.flow?.info?.length) await msgbox.alert(res.flow.info.join('\n'), title);
      return true;
    } finally {
      stepping = false;
    }
  }

  interface ProposalPatch {
    values?: Record<string, unknown>;
    rows?: Record<string, RowPatch[]>;
  }

  function applyProposal(patch: ProposalPatch | undefined) {
    if (!patch) return;
    if (patch.values) draft = { ...draft, ...patch.values };
    if (patch.rows && buffer) {
      for (const [cid, rows] of Object.entries(patch.rows)) applyRows(buffer.agg, buffer.node, cid, rows);
      // A proposal that moved rows moved what the totals read
      for (const endpoint of rowsChangeEndpoints) rowsChanged(endpoint);
    }
  }

  // ── on_rows_change: what the rows add up to ───────────────────────────────
  // A proposal on the document each time the rows of a collection change, and
  // once when the form opens. Changes in a row coalesce into one call; an
  // answer overtaken by a newer call is dropped. What it writes on `transient`
  // fields is shown, not edited: it goes into the loaded values too, so the
  // form does not look changed by a total.
  let rowsChangeEndpoints = $derived(rowsChangeOf(view.layout));
  const rowsChangePending = new Set<string>();
  const rowsChangeSeq = new Map<string, number>();

  function rowsChangeOf(layout: unknown, found: string[] = []): string[] {
    if (Array.isArray(layout)) for (const item of layout) rowsChangeOf(item, found);
    else if (layout && typeof layout === 'object') {
      const obj = layout as Record<string, unknown>;
      const spec = obj.on_rows_change as { endpoint?: string } | undefined;
      if (obj.type === 'collection' && spec?.endpoint && !found.includes(spec.endpoint)) {
        found.push(spec.endpoint);
      }
      for (const [key, value] of Object.entries(obj)) {
        if (!key.startsWith('$') && typeof value === 'object') rowsChangeOf(value, found);
      }
    }
    return found;
  }

  function rowsChanged(endpoint: string) {
    if (!buffer || rowsChangePending.has(endpoint)) return;
    rowsChangePending.add(endpoint);
    setTimeout(() => {
      rowsChangePending.delete(endpoint);
      void runRowsChange(endpoint);
    }, 0);
  }

  async function runRowsChange(endpoint: string) {
    if (!buffer) return;
    const seq = (rowsChangeSeq.get(endpoint) ?? 0) + 1;
    rowsChangeSeq.set(endpoint, seq);
    const res = await api.endpoint(endpoint, { tree: snapshot(buffer.node, draft) });
    if (rowsChangeSeq.get(endpoint) !== seq) return;
    if (res.status !== 'success') {
      internalStatus = { message: errorText(res, _('Error')), type: 'error' };
      return;
    }
    const values = ((res.data as ProposalPatch | undefined)?.values) ?? {};
    draft = { ...draft, ...values };
    const shown = Object.fromEntries(Object.entries(values).filter(([k]) => transientFields.has(k)));
    if (Object.keys(shown).length) original = { ...original, ...shown };
  }

  onMount(() => {
    for (const endpoint of untrack(() => rowsChangeEndpoints)) rowsChanged(endpoint);
  });

  /** Save on the last phase, step forward on the others: one key for both. */
  function primaryAction() {
    if (phases.length > 0 && !onLastPhase) nextPhase();
    else saveDocument();
  }

  /**
   * The save, judged first when the last phase has a judge: its fields, then
   * the server on the whole document, then the save. A refusal stays, or goes
   * back to the phase it names.
   */
  async function saveDocument() {
    const endpoint = phases.length > 0 && onLastPhase ? phase?.next?.endpoint : undefined;
    if (endpoint) {
      let valid = true;
      for (const f of phaseFields(phase!)) if (!validateField(f.name)) valid = false;
      if (!valid) { focusFirstError(); return; }
      if (!(await runProposal(endpoint))) return;
    }
    await handleSave();
  }

  // ── Save / Cancel ──────────────────────────────────────────────────────────

  /** A refusal by field: each error under its field, and at the top only those
   *  with nowhere else to appear (a password the generated form leaves out). */
  function showFieldErrors(message: string, fieldErrors: Record<string, string>) {
    errors = fieldErrors;
    const shown = new Set(flatFields.map((f) => f.name));
    const elsewhere = Object.entries(errors).filter(([name]) => !shown.has(name));
    if (elsewhere.length > 0) {
      internalStatus = {
        message: `${message}: ` + elsewhere.map(([name, msg]) => `${name}: ${msg}`).join('; '),
        type: 'error',
      };
    }
    focusFirstError();
  }

  async function handleSave() {
    if (!validateAll()) {
      // A field of a phase left behind: back there, where it can be fixed
      const at = phases.findIndex((p) => phaseFields(p).some((f) => f.name in errors));
      if (at >= 0 && at !== phaseIdx) { phaseIdx = at; await tick(); }
      focusFirstError();
      return;
    }
    saving = true;
    internalStatus = undefined;
    try {
      const src = view.source;
      let res;

      if (isModelMode && persist) {
        // Step C: DB CRUD via standard endpoint — only send declared form fields,
        // plus what a button frame edited: those are fields of this record too,
        // declared in another descriptor, and dropping them would lose an edit
        // the user made through a button this form put on screen.
        const fieldNames = new Set([...flatFields.map(f => f.name), ...frameFields]);
        const payload = Object.fromEntries(Object.entries(savedValues()).filter(([k]) => fieldNames.has(k)));
        const id = resolveRecordId();
        // Judged: the table's rules may ask before anything is written
        if (id === null || id === undefined) {
          res = await callJudged('db', { table: src!.model, method: 'create', data: payload }, groupLabel);
        } else {
          res = await callJudged('db', { table: src!.model, method: 'update', id, data: payload }, groupLabel);
        }
      } else if (src?.save_endpoint && persist) {
        // Step B: custom save endpoint
        res = await callJudged(src.save_endpoint, {
          ...resolvePass(src.pass ?? {}),
          data: savedValues(),
        }, groupLabel);
      } else {
        // Step A: the record is someone else's to write — a caller holding local
        // data, or the frame that owns the aggregate. If it refuses, the form
        // stays dirty and says why, rather than looking saved.
        try {
          await onSave?.(savedValues());
        } catch (e) {
          // A question dismissed: nothing written, nothing to report, still dirty
          if (e instanceof FlowCancelled) return;
          // Saved by someone else first: theirs as loaded, mine on top, still dirty
          if (e instanceof FlowMerged) {
            original = { ...original, ...e.loaded };
            draft = { ...draft, ...e.values };
            errors = {};
            internalStatus = { message: e.message, type: 'warning' };
            return;
          }
          if (e instanceof FlowRefused && e.patch) draft = { ...draft, ...e.patch };
          if (e instanceof FlowRefused && e.errors) showFieldErrors(e.message, e.errors);
          else internalStatus = { message: e instanceof Error ? e.message : String(e), type: 'error' };
          return;
        }
        original = { ...draft };
        onEvent?.('form_save', { ...draft });
        return;
      }

      // A question dismissed: nothing written, nothing to report, still dirty
      if (res.cancelled) return;
      if (res.status !== 'success') {
        // A refusal may still set values: the rule says what to fill in
        if (res.flow?.patch) draft = { ...draft, ...res.flow.patch };
        const errData = res.data as Record<string, unknown> | undefined;
        if (errData?.errors) {
          showFieldErrors(errorText(res, _('Error saving')), errData.errors as Record<string, string>);
        } else {
          internalStatus = { message: errorText(res, _('Error saving')), type: 'error' };
        }
        return;
      }

      // Merge saved data back if returned (e.g. server-assigned fields)
      if (res.data && typeof res.data === 'object') {
        original = { ...draft, ...(res.data as Record<string, unknown>) };
        draft = { ...original };
      } else {
        original = { ...draft };
      }
      for (const name of secretColumns) {
        delete original[name];
        delete draft[name];
      }
      internalStatus = { message: _('Saved'), type: 'success' };
      setTimeout(() => { if (internalStatus?.type === 'success') internalStatus = undefined; }, 3000);
      onEvent?.('form_save', { ...original });
      await onSave?.({ ...original }, res.flow);
    } finally {
      saving = false;
    }
  }

  // Esc reaches here too, and a key held down would otherwise stack dialogs: the
  // second `show()` takes the resolver of the first, and the first `await` never
  // returns — a form that quietly refuses to close.
  let confirming = $state(false);

  async function handleCancel() {
    if (confirming) return;
    if (unsaved) {
      confirming = true;
      try {
        if (!(await msgbox.confirm(_('The changes to this record will be lost.'), _('Unsaved changes'),
                                   { confirm: _('Discard changes'), cancel: _('Keep editing'), danger: true }))) return;
      } finally {
        confirming = false;
      }
    }
    draft = { ...original };
    errors = {};
    onCancel?.();
    onEvent?.('form_discard', { ...original });
  }

  // ── Keyboard ───────────────────────────────────────────────────────────────

  function handleContainerKeydown(e: KeyboardEvent) {
    if (e.key === 'Tab' && trapFocus) { keepTabInside(e); return; }
    if (!isEditable) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      // Past the first step, Esc steps back: leaving the document is the first
      // step's Esc, as it is a form's
      if (phaseIdx > 0) enterPhase(phaseIdx - 1);
      else handleCancel();
    } else if (e.key === 'F12' || (e.key === 'Enter' && e.ctrlKey)) {
      e.preventDefault();
      primaryAction();
    }
  }

  // ── Focus kept in the page (trapFocus) ────────────────────────────────────

  let containerEl = $state<HTMLElement | undefined>(undefined);

  const TABBABLE_SEL =
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
    'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  /** From the last stop back to the first, and the other way with Shift. */
  function keepTabInside(e: KeyboardEvent) {
    if (!containerEl) return;
    const stops = Array.from(containerEl.querySelectorAll<HTMLElement>(TABBABLE_SEL))
      .filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (stops.length === 0) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    const at = document.activeElement as HTMLElement | null;
    const inside = !!at && containerEl.contains(at) && at !== containerEl;
    if (e.shiftKey && (!inside || at === first)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (!inside || at === last)) {
      e.preventDefault();
      first.focus();
    }
  }

  // Focusable from code only (-1, never a Tab stop): what a click on an empty
  // spot falls back to, so the keys still reach the form
  $effect(() => {
    if (!containerEl) return;
    if (trapFocus) containerEl.tabIndex = -1;
    else containerEl.removeAttribute('tabindex');
  });

  /** A click on an empty spot leaves the focus nowhere: it stays with the form. */
  function keepFocusHere() {
    if (!trapFocus || !containerEl) return;
    queueMicrotask(() => {
      if (containerEl && !containerEl.contains(document.activeElement)) {
        containerEl.focus({ preventScroll: true });
      }
    });
  }

  // Enter in a plain text/number input → advance to next focusable in field area
  function handleFieldAreaKeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter') return;
    const target = e.target as HTMLElement;
    if (
      target instanceof HTMLInputElement &&
      target.type !== 'submit' &&
      target.type !== 'button'
    ) {
      e.preventDefault();
      advanceFocus(target);
    }
  }

  function advanceFocus(from: HTMLElement) {
    if (!fieldAreaEl) return;
    const focusables = Array.from(fieldAreaEl.querySelectorAll<HTMLElement>(FOCUSABLE_SEL));
    const idx = focusables.indexOf(from);
    if (idx >= 0 && idx < focusables.length - 1) {
      focusables[idx + 1].focus();
    }
  }

  // ── Focus management ───────────────────────────────────────────────────────

  let fieldAreaEl: HTMLDivElement;

  // Includes bits-ui DatePicker segments ([data-segment]) in addition to native inputs.
  const FOCUSABLE_SEL =
    'input:not([disabled]):not([readonly]):not([type="hidden"]), ' +
    'textarea:not([disabled]):not([readonly]), ' +
    '[data-segment]:not([data-segment="literal"])';

  function focusFirstField() {
    if (!isEditable || !fieldAreaEl) return;
    const autofocusName = view.source?.autofocus;
    if (autofocusName) {
      focusableOf(fieldAreaEl.querySelector(`[data-field="${autofocusName}"]`))?.focus();
    } else {
      // A step of rows has no field: its grid takes the keyboard instead
      const target = fieldAreaEl.querySelector<HTMLElement>(FOCUSABLE_SEL)
        ?? fieldAreaEl.querySelector<HTMLElement>('.kb-datatable');
      target?.focus();
    }
  }

  // The selector is a list: it is applied inside the field's element, since a
  // prefix in front of it would only bind its first alternative.
  function focusableOf(fieldEl: Element | null): HTMLElement | null {
    return fieldEl?.querySelector<HTMLElement>(FOCUSABLE_SEL) ?? null;
  }

  // The first field in error as the form lays them out, whatever order the
  // errors arrived in.
  function focusFirstError() {
    if (!fieldAreaEl) return;
    for (const el of fieldAreaEl.querySelectorAll<HTMLElement>('[data-field]')) {
      const name = el.dataset.field;
      if (!name || !(name in errors)) continue;
      const target = focusableOf(el);
      if (target) { target.focus(); return; }
    }
  }

  // Local mode: focus at mount. Async modes: focus after loadData() completes.
  onMount(() => {
    if (!isAsyncMode) focusFirstField();
  });

  // ── Toolbar layout (policy overrides global defaults) ─────────────────────

  const formCfg = getConfig().form;
  let toolbarPosition = $derived(policy.toolbar_position ?? formCfg.toolbar_position);
  let buttonAlign = $derived(policy.button_align ?? formCfg.button_align);
  let buttonStyle = $derived(policy.button_style ?? formCfg.button_style);

  // ── Toolbar ────────────────────────────────────────────────────────────────

  let toolbarActions = $derived(
    (() => {
      const items = view.actions?.toolbar ?? (isEditable ? ['save', 'cancel'] : []);
      return items.map((item) => (typeof item === 'string' ? { id: item } : item));
    })()
  );

  const STATUS_ICON: Record<string, string> = {
    info: 'ℹ',
    warning: '⚠',
    error: '✕',
    success: '✓'
  };
  const STATUS_COLOR: Record<string, string> = {
    info: 'text-brand',
    warning: 'text-warning',
    error: 'text-danger',
    success: 'text-success'
  };
</script>

<!-- Container: F12 / Ctrl+Enter / Escape handled here -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  bind:this={containerEl}
  class="kb-form-container flex h-full flex-col overflow-hidden"
  onkeydown={handleContainerKeydown}
  onclick={keepFocusHere}
  role="region"
  aria-label={view.title ?? 'Form'}
>
  {#if showToolbar && toolbarPosition === 'top'}
    {@render toolbar('bottom')}
  {/if}

  <!-- ── Field area ──────────────────────────────────────────────────────── -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    bind:this={fieldAreaEl}
    class="relative min-h-0 flex-1 overflow-y-auto p-4"
    class:kb-form-fills={layoutFills}
    onkeydown={handleFieldAreaKeydown}
    role="form"
  >
    {#if waitingForTrigger}
      <!-- Placeholder: trigger not yet arrived -->
      <div class="flex h-full items-center justify-center">
        <p style="color: var(--kb-text-subtle)" class="text-sm">
          {_('Select an item to view the detail.')}
        </p>
      </div>

    {:else if loading}
      <!-- Loading overlay -->
      <div class="flex h-full items-center justify-center gap-2"
           style="color: var(--kb-text-subtle)">
        <Loader size={16} class="animate-spin" />
        <span class="text-sm">{_('Loading…')}</span>
      </div>

    {:else if view.layout && phase}
      {@render phaseSteps()}
      {#each phases.slice(0, phaseIdx) as done, i (done.id)}
        {@render phaseSummary(done, i)}
      {/each}
      {@render renderLayout(phaseNodes(phase), groupLabel)}

    {:else if view.layout}
      {@render renderLayout(view.layout as LayoutNode[], groupLabel)}

    {:else}
      {#if fieldGroups.length === 0}
        <p class="text-sm" style="color: var(--kb-text-subtle)">
          {_('No fields configured.')}
        </p>
      {/if}

      {#each fieldGroups as group (group[0].name)}
        {#if group.length === 1}
          {@const own = widthOf(group[0])}
          <div class="mb-4" style={own != null && group[0].width == null ? `max-width: ${own}` : ''}
               data-field={group[0].name}>
            {@render fieldContent(group[0])}
          </div>
        {:else}
          <div class="mb-4 flex gap-4">
            {#each group as field (field.name)}
              <div style={fieldWidthStyle(field)} data-field={field.name}>
                {@render fieldContent(field)}
              </div>
            {/each}
          </div>
        {/if}
      {/each}
    {/if}
  </div>

  {#if showToolbar && toolbarPosition === 'bottom'}
    {@render toolbar('top')}
  {/if}
</div>

<!-- ── Toolbar snippet ───────────────────────────────────────────────────── -->
{#snippet toolbar(borderSide: 'top' | 'bottom')}
  <div
    class="flex flex-shrink-0 items-center gap-2 bg-kb-surface px-4 py-2
    {borderSide === 'top' ? 'border-t' : 'border-b'} border-kb-border"
  >
    {#if buttonAlign === 'right'}
      <!-- Status on LEFT (flex-1 absorbs space), buttons pinned RIGHT -->
      <div class="flex flex-1 items-center gap-2">
        {@render statusArea()}
        {#if toolbarExtra}{@render toolbarExtra()}{/if}
      </div>
      <div class="flex items-center gap-2">
        {@render actionButtons()}
      </div>
    {:else}
      <!-- Buttons on LEFT, status on RIGHT (flex-1 absorbs space) -->
      {@render actionButtons()}
      <div class="flex flex-1 items-center justify-end gap-3">
        {@render statusArea()}
        {#if toolbarExtra}{@render toolbarExtra()}{/if}
      </div>
    {/if}
  </div>
{/snippet}

<!-- ── Action buttons snippet ───────────────────────────────────────────── -->
{#snippet actionButtons()}
  {#if isEditable}
    {#each toolbarActions as action (action.id)}
      {#if action.id === 'save' && phases.length > 0 && !onLastPhase}
        <!-- Not the last step: the primary action leaves it, and says where to -->
        <button
          class="btn btn-primary py-1.5 text-xs"
          disabled={saving || stepping}
          onclick={nextPhase}
          title={_('Next (F12 or Ctrl+Enter)')}
        >
          {phase?.next?.label ?? _('Next')}
        </button>
      {:else if action.id === 'save'}
        <button
          class="btn btn-primary py-1.5 text-xs"
          disabled={saving || stepping}
          onclick={saveDocument}
          title={submit === 'confirm' ? _('Confirm (F12 or Ctrl+Enter)') : _('Save (F12 or Ctrl+Enter)')}
        >
          {#if buttonStyle === 'icon' || buttonStyle === 'icon-label'}
            <Check size={14} />
          {/if}
          {#if buttonStyle !== 'icon'}
            <!-- An intermediate frame confirms; only the root saves. Said the same
                 everywhere, the user at the third level believes it reached the
                 database (§12). -->
            {saving ? _('Saving…') : (action.label ?? (submit === 'confirm' ? _('Confirm') : _('Save')))}
          {/if}
        </button>
      {:else if action.id === 'cancel'}
        {#if phaseIdx > 0}
          <button
            class="btn btn-secondary py-1.5 text-xs"
            disabled={saving || stepping}
            onclick={() => enterPhase(phaseIdx - 1)}
          >
            {_('Back')}
          </button>
        {/if}
        <button
          class="btn btn-secondary py-1.5 text-xs"
          disabled={saving}
          onclick={handleCancel}
          title={_('Cancel (Esc)')}
        >
          {#if buttonStyle === 'icon' || buttonStyle === 'icon-label'}
            <X size={14} />
          {/if}
          {#if buttonStyle !== 'icon'}
            {action.label ?? _('Cancel')}
          {/if}
        </button>
      {:else if action.id === 'separator'}
        <span class="mx-1 h-5 border-l border-kb-border"></span>
      {:else}
        <!-- Custom action — extended in Step B/C -->
        <button class="btn btn-secondary py-1.5 text-xs" disabled>
          {action.label ?? action.id}
        </button>
      {/if}
    {/each}
  {/if}
{/snippet}

<!-- ── Status area snippet ───────────────────────────────────────────────── -->
{#snippet statusArea()}
  {@const activeStatus = internalStatus ?? status}
  {#if activeStatus}
    <span class="flex items-center gap-1 text-xs {STATUS_COLOR[activeStatus.type ?? 'info']}">
      <span aria-hidden="true">{STATUS_ICON[activeStatus.type ?? 'info']}</span>
      {activeStatus.message}
    </span>
  {:else if dirty && isEditable}
    <span class="text-xs" style="color: var(--kb-text-subtle)">{_('Unsaved changes')}</span>
  {/if}
{/snippet}

<!-- ── Field content snippet ────────────────────────────────────────────── -->
{#snippet fieldContent(field: FormField)}
  {@const fieldReadonly = isFieldReadonly(field)}
  {@const error = errors[field.name]}
  {@const widgetType = resolveWidget(field)}
  {@const buttons = fieldButtons(field, widgetType, fieldReadonly)}

  <!-- The field's keys: F1 and Escape for its help, whatever widget it has.
       `contents`, so the wrapper changes nothing in the layout. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="contents" onkeydown={(e) => fieldKeys(e, field)}>

  <!-- Label (not for boolean — boolean has its own inline label) -->
  {#if widgetType !== 'boolean'}
    <label for="field-{field.name}" class="mb-1 block text-sm font-medium text-kb-text">
      {field.label ?? field.name}
      {#if isRequired(field) && isEditable}
        <span class="ml-0.5 text-danger">*</span>
      {/if}
      {@render help(field)}
    </label>
  {/if}

  <!-- Widget; `highlight` sets it on a band of its own (a total) -->
  <div id="field-{field.name}" class:kb-field-highlight={field.highlight === true}
       class:kb-field-hosts={buttons.length > 0}
       style:--kb-field-buttons={buttons.length ? buttonsRoom(buttons.length) : null}>
    {#if widgetType === 'text' || widgetType === 'password'}
      <WidgetText
        value={draft[field.name]}
        onchange={(v) => patch(field.name, v)}
        onblur={() => leaveField(field.name)}
        readonly={fieldReadonly}
        type={widgetType}
        {field}
      />
    {:else if widgetType === 'suggest'}
      <WidgetSuggest
        value={draft[field.name]}
        onchange={(v) => patch(field.name, v)}
        onblur={() => leaveField(field.name)}
        readonly={fieldReadonly}
        model={view.source?.model}
        {field}
      />
    {:else if widgetType === 'textarea'}
      <WidgetTextarea
        value={draft[field.name]}
        onchange={(v) => patch(field.name, v)}
        onblur={() => leaveField(field.name)}
        readonly={fieldReadonly}
        {field}
      />
    {:else if widgetType === 'markdown'}
      <WidgetMarkdown
        value={draft[field.name]}
        onchange={(v) => patch(field.name, v)}
        onblur={() => leaveField(field.name)}
        readonly={fieldReadonly}
        {field}
      />
    {:else if widgetType === 'number'}
      <WidgetNumber
        value={draft[field.name]}
        onchange={(v) => patch(field.name, v)}
        onblur={() => leaveField(field.name)}
        readonly={fieldReadonly}
        {field}
      />
    {:else if widgetType === 'date' || widgetType === 'datetime'}
      <WidgetDate
        value={draft[field.name]}
        onchange={(v) => patch(field.name, v)}
        onblur={() => leaveField(field.name)}
        readonly={fieldReadonly}
        granularity={widgetType === 'datetime'
          ? ((field.granularity as 'hour' | 'minute' | 'second' | undefined) ?? 'minute')
          : 'day'}
        {field}
      />
    {:else if widgetType === 'time'}
      <WidgetTime
        withDate={typeWidget(field) === 'datetime'}
        value={draft[field.name]}
        onchange={(v) => patch(field.name, v)}
        onblur={() => leaveField(field.name)}
        oninvalid={(m) => widgetInvalid(field.name, m)}
        readonly={fieldReadonly}
        {field}
      />
    {:else if widgetType === 'boolean'}
      <div class="flex items-center gap-3">
        <WidgetBoolean
          value={draft[field.name]}
          onchange={(v) => patch(field.name, v)}
          onblur={() => leaveField(field.name)}
          readonly={fieldReadonly}
          {field}
        />
        <span class="text-sm font-medium text-kb-text">
          {field.label ?? field.name}
          {#if isRequired(field) && isEditable}
            <span class="ml-0.5 text-danger">*</span>
          {/if}
          {@render help(field)}
        </span>
      </div>
    {:else if widgetType === 'combobox'}
      <WidgetCombobox
        value={draft[field.name]}
        onchange={(v) => patch(field.name, v)}
        onblur={() => leaveField(field.name)}
        readonly={fieldReadonly}
        {field}
      />
    {:else if widgetType === 'fk'}
      <WidgetFKCombobox
        value={draft[field.name]}
        onchange={(v) => patch(field.name, v)}
        onblur={() => leaveField(field.name)}
        readonly={fieldReadonly}
        {field}
        filters={lookupFilters(field, draft)}
      />
    {:else if widgetType === 'json'}
      <WidgetJson
        value={draft[field.name]}
        onchange={(v) => patch(field.name, v)}
        onblur={() => leaveField(field.name)}
        oninvalid={(m) => widgetInvalid(field.name, m)}
        readonly={fieldReadonly}
        {field}
      />
    {:else if widgetType === 'media' && mediaColumns.has(field.name)}
      <WidgetMedia
        value={draft[field.name]}
        onchange={(v) => patch(field.name, v)}
        readonly={fieldReadonly}
        {field}
        table={view.source!.model!}
        column={mediaColumns.get(field.name)!}
        recordId={mediaRecordId}
      />
    {:else if widgetType === 'files' && mediaColumns.has(field.name)}
      <!-- A Files column is `editable: false` because the row holds no value
           of it: its files are written through their own gestures, which the
           server checks one by one. -->
      <WidgetFiles
        readonly={!isEditable || field.readonly === true || isReadonlyByCondition(field)}
        {field}
        table={view.source!.model!}
        column={mediaColumns.get(field.name)!}
        recordId={mediaRecordId}
      />
    {:else if widgetType.includes('.') && pluginLoader}
      <!-- A widget with a dot is a plugin's (`acl.access`), found as the
           components of `type: plugin` pages are. It gets the whole draft too:
           a plugin widget may show what other fields make of this one. -->
      <PluginComponent
        loader={pluginLoader}
        componentId={widgetType}
        value={draft[field.name]}
        onchange={(v: unknown) => patch(field.name, v)}
        onblur={() => leaveField(field.name)}
        readonly={fieldReadonly}
        record={draft}
        {field}
      />
    {:else if widgetType === 'codeset'}
      <WidgetCodeSet
        value={draft[field.name]}
        onchange={(v) => patch(field.name, v)}
        onblur={() => leaveField(field.name)}
        readonly={fieldReadonly}
        {field}
      />
    {:else if widgetType === 'refset'}
      <WidgetRefSet
        value={draft[field.name]}
        onchange={(v) => patch(field.name, v)}
        onblur={() => leaveField(field.name)}
        readonly={fieldReadonly}
        {field}
      />
    {:else if widgetType === 'checklist'}
      <WidgetChecklist
        value={draft[field.name]}
        onchange={(v) => patch(field.name, v)}
        onblur={() => leaveField(field.name)}
        readonly={fieldReadonly}
        {field}
      />
    {:else}
      <WidgetText
        value={draft[field.name]}
        onchange={(v) => patch(field.name, v)}
        onblur={() => leaveField(field.name)}
        readonly={fieldReadonly}
        {field}
      />
    {/if}
    {#if buttons.length > 0}
      <!-- Tab skips them, as it skips the arrow of a combobox: the keyboard has
           F4 for the first -->
      <div class="kb-field-buttons">
        {#each buttons as button, i (button.id)}
          {@const Icon = resolveIcon(button.icon) ?? Search}
          <button
            type="button"
            tabindex="-1"
            class="p-1 text-kb-text-subtle hover:text-kb-text"
            title={i === 0 ? `${button.label} (F4)` : button.label}
            aria-label={button.label}
            disabled={busyField !== null}
            onmousedown={(e) => e.preventDefault()}
            onclick={() => runFieldButton(field, button)}
          >
            {#if busyField === `${field.name}.${button.id}`}
              <Loader size={16} class="animate-spin" />
            {:else}
              <Icon size={16} />
            {/if}
          </button>
        {/each}
      </div>
    {/if}
  </div>

  <!-- Under the field the error, and the help only when the form shows it
       inline: otherwise it is on request (FieldHelp) -->
  <!-- As wide as a line of reading, not as the field: a number is only as wide
       as its digits, and its help would wrap every few words. -->
  {#if helpInline && field.help}
    <p class="mt-1 w-max max-w-[min(65ch,80vw)] whitespace-pre-line text-xs
              text-[var(--kb-text-subtle)]">{field.help}</p>
  {/if}
  {#if error}
    <p class="mt-1 text-xs text-danger">{error}</p>
  {/if}
  </div>
{/snippet}

{#snippet help(field: FormField)}
  {#if field.help && !helpInline}
    <FieldHelp
      text={field.help as string}
      label={field.label ?? field.name}
      onguide={() => { helpOpen = null; openGuide(guideFocus(field)); }}
      bind:open={() => helpOpen === field.name, (v) => (helpOpen = v ? field.name : null)}
    />
  {/if}
{/snippet}

<!-- ── Layout engine snippets ─────────────────────────────────────────────── -->

<!-- `groupLabel` is the name of what encloses these nodes — a tab — so a grid
     whose label moved onto the tab can still name the frame it opens. -->
{#snippet renderLayout(nodes: LayoutNode[], groupLabel: string | undefined)}
  {#each nodes.filter((n) => 'name' in n || isShown(n, conditionContext)) as node}
    {#if 'name' in node}
      {#if !isFieldHidden((node as FormField).name)}
        <div class="mb-4" data-field={(node as FormField).name}>
          {@render fieldContent(node as FormField)}
        </div>
      {/if}
    {:else if node.type === 'collection'}
      {#if buffer && (node as CollectionNode).height === 'fill'}
        <!-- The room the form has left, a band at least -->
        <div class="kb-form-fill">{@render collectionNode(node as CollectionNode, groupLabel)}</div>
      {:else if buffer}
        {@render collectionNode(node as CollectionNode, groupLabel)}
      {/if}
    {:else if node.type === 'plugin'}
      {#if pluginLoader}
        <PluginComponent
          loader={pluginLoader}
          componentId={(node as PluginNode).component}
          {...((node as PluginNode).props ?? {})}
          model={view.source?.model}
          recordId={mediaRecordId}
          record={draft}
        />
      {/if}
    {:else if node.type === 'button'}
      {@render buttonNode(node as ButtonNode)}
    {:else if node.type === 'section'}
      {@render sectionNode(node as SectionNode)}
    {:else if node.type === 'hr'}
      <hr class="my-4" style="border-color: var(--kb-border)" />
    {:else if node.type === 'label'}
      {@render labelNode(node as LabelNode)}
    {:else if node.type === 'tabs'}
      {@render tabsNode(node as TabsNode)}
    {:else if node.type === 'row'}
      {@render rowNode(node as RowNode)}
    {/if}
  {/each}
{/snippet}

{#snippet collectionNode(node: CollectionNode, groupLabel: string | undefined)}
  <CollectionView
    {node}
    agg={buffer!.agg}
    parent={buffer!.node}
    record={draft}
    readonly={!isEditable || !!node.readonly}
    fallbackLabel={groupLabel}
    onCommand={async (endpoint, scope, title) => { await runProposal(endpoint, scope, title); }}
    onRowsChange={node.on_rows_change ? () => rowsChanged(node.on_rows_change!.endpoint) : undefined}
  />
{/snippet}

{#snippet columnFields(fields: (SectionField | FillerField)[])}
  <div class="flex flex-wrap" style="column-gap: var(--kb-form-gap, 1rem)">
    {#each fields.filter((i) => 'filler' in i || !isFieldHidden((i as SectionField).name)) as item}
      {#if 'filler' in item}
        <div style="flex: 0 0 100%; height: 0"></div>
      {:else}
        {@const f = item as SectionField}
        <div
          class="mb-4 min-w-0"
          style={columnFieldFlex(widthOf(f))}
          data-field={f.name}
        >
          {@render fieldContent(f)}
        </div>
      {/if}
    {/each}
  </div>
{/snippet}

{#snippet sectionGrid(node: SectionNode)}
  {#if Array.isArray(node.columns)}
    {@const colDefs = node.columns as ColumnDef[]}
    <div class="flex gap-6" style="flex-wrap: wrap">
      {#each colDefs as col}
        <div style="flex: 1 1 var(--kb-form-col-min, 15rem); min-width: 0">
          {@render columnFields(col.fields)}
        </div>
      {/each}
    </div>
  {:else}
    {@const cols = (node.columns as number | undefined) ?? 1}
    <div
      class="grid gap-x-4 gap-y-0"
      style={cols === 1
        ? 'grid-template-columns: 1fr'
        : `grid-template-columns: repeat(auto-fit, minmax(max(calc(100% / ${cols} - 1rem), var(--kb-form-col-min, 15rem)), 1fr))`}
    >
      {#each ((node as any).fields ?? []).filter((f: FormField) => !isFieldHidden(f.name)) as field (field.name)}
        <div class="mb-4" data-field={field.name}>
          {@render fieldContent(field as FormField)}
        </div>
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet sectionNode(node: SectionNode)}
  {#if node.border}
    <fieldset
      class="mb-4 rounded px-4 pb-2 pt-1"
      style="border: 1px solid var(--kb-border)"
    >
      {#if node.label}
        <legend class="px-2 text-sm font-semibold" style="color: var(--kb-text)">
          {node.label}
        </legend>
      {/if}
      {@render sectionGrid(node)}
    </fieldset>
  {:else}
    <div class="mb-2">
      {#if node.label}
        <p class="mb-2 text-sm font-semibold" style="color: var(--kb-text)">{node.label}</p>
      {/if}
      {@render sectionGrid(node)}
    </div>
  {/if}
{/snippet}

{#snippet labelNode(node: LabelNode)}
  {#if node.style === 'heading'}
    <h3 class="mb-3 mt-1 text-base font-semibold" style="color: var(--kb-text)">{node.text}</h3>
  {:else if node.style === 'subheading'}
    <h4 class="mb-2 mt-1 text-sm font-semibold" style="color: var(--kb-text)">{node.text}</h4>
  {:else}
    <p class="mb-2 text-sm" style="color: var(--kb-text-subtle)">{node.text}</p>
  {/if}
{/snippet}

{#snippet tabsNode(tabs: TabsNode)}
  {@const tabKey = tabs.id ?? tabs.pages.map((p) => p.label).join('|')}
  {@const node = { ...tabs, pages: tabs.pages.filter((p) => isShown(p, conditionContext)) }}
  {@const activeIdx = Math.min(tabStates[tabKey] ?? 0, Math.max(node.pages.length - 1, 0))}
  {@const fill = node.height === 'fill'}
  <div class={fill ? 'kb-form-fill' : 'mb-4'}>
    {#if node.pages.length === 0}
      <!-- every page hidden by its visible_if -->
    {:else if node.pages.length === 1}
      <!-- A strip with one tab reads as a mistake, and the container is there for
           a reason that has nothing to do with the reader: a collection lives in
           a `tabs` even alone, so a derived plugin can put a sibling next to it.
           So it wears the label of a band until a second page arrives — the same
           decision `TabView` already takes for a panel area. -->
      {@const only = node.pages[0]}
      {@const count = countOf(only.count)}
      <p class="mb-2 text-sm font-semibold" style="color: var(--kb-text)">
        {only.label}{#if count !== null}&nbsp;({count}){/if}
      </p>
      {#if fill}
        <div class="kb-form-fill-page">{@render renderLayout(filling(only.layout), only.label)}</div>
      {:else}
        {@render renderLayout(only.layout, only.label)}
      {/if}
    {:else}
    <div class="flex border-b" style="border-color: var(--kb-border)">
      {#each node.pages as page, i}
        {@const count = countOf(page.count)}
        <button
          type="button"
          class="-mb-px border-b-2 px-4 py-2 text-sm transition-colors"
          style={i === activeIdx
            ? 'border-color: var(--kb-accent); color: var(--kb-accent); font-weight: 500'
            : 'border-color: transparent; color: var(--kb-text-subtle)'}
          onclick={() => { tabStates[tabKey] = i; }}
        >
          <!-- The count answers what an empty tab costs to discover: a click. -->
          {page.label}{#if count !== null}&nbsp;({count}){/if}
        </button>
      {/each}
    </div>
    {#each node.pages as page, i}
      <div class={i !== activeIdx ? 'hidden' : fill ? 'kb-form-fill-page pt-4' : 'pt-4'}>
        {@render renderLayout(fill ? filling(page.layout) : page.layout, page.label)}
      </div>
    {/each}
    {/if}
  </div>
{/snippet}

{#snippet buttonNode(node: ButtonNode)}
  {@const count = buttonCount(node)}
  {@const Icon = resolveIcon(node.icon)}
  <div class="mb-4">
    <button
      type="button"
      class="btn btn-secondary py-1.5 text-xs"
      disabled={busyButton !== null}
      onclick={() => openButton(node)}
    >
      {#if Icon}<Icon size={14} />{/if}
      {node.label}{#if count !== null}&nbsp;({count}){/if}
    </button>
  </div>
{/snippet}

{#snippet phaseSteps()}
  <!-- The steps, named: where the person is, what is behind (a way back), what
       is still ahead. -->
  <ol class="kb-phase-steps">
    {#each phases as p, i (p.id)}
      <li class="kb-phase-step" class:current={i === phaseIdx} class:done={i < phaseIdx}>
        {#if i < phaseIdx}
          <button type="button" onclick={() => enterPhase(i)}>
            <span class="kb-phase-num">{i + 1}</span>{p.label ?? p.id}
          </button>
        {:else}
          <span aria-current={i === phaseIdx ? 'step' : undefined}>
            <span class="kb-phase-num">{i + 1}</span>{p.label ?? p.id}
          </span>
        {/if}
      </li>
    {/each}
  </ol>
{/snippet}

{#snippet phaseSummary(p: FormPhase, index: number)}
  {@const shown = (p.summary ?? [])
    .map((name) => flatFields.find((f) => f.name === name))
    .filter((f): f is FormField => !!f)}
  <!-- What a phase left behind filled in, read only; a click goes back to it.
       A phase that names nothing to show (the rows) leaves no empty band. -->
  {#if shown.length > 0}
    <button type="button" class="kb-phase-summary" onclick={() => enterPhase(index)}
            title={_t('Back to {step}', { step: p.label ?? p.id })}>
      {#each shown as f (f.name)}
        <div class="kb-phase-summary-field">{@render fieldContent({ ...f, readonly: true })}</div>
      {/each}
    </button>
  {/if}
{/snippet}

{#snippet rowNode(node: RowNode)}
  <div class="mb-4 flex gap-4">
    {#each node.children.filter((c) => isShown(c, conditionContext)) as col}
      <div style="flex: {col.weight ?? 1} 1 0; min-width: 0">
        {@render renderLayout(col.layout, groupLabel)}
      </div>
    {/each}
  </div>
{/snippet}

<style>
  /* Focused only to keep the keys when a click lands on an empty spot */
  .kb-form-container:focus { outline: none; }

  /* A field set apart, a total under the rows: on a band of the surface */
  .kb-field-highlight {
    background: var(--kb-surface-subtle);
    border-radius: 0.375rem;
    padding: 0.4rem 0.6rem;
  }

  /* The buttons inside a field: the first at the end, the text stops before them */
  .kb-field-hosts { position: relative; }
  .kb-field-hosts :global(input) { padding-right: calc(0.75rem + var(--kb-field-buttons)); }
  .kb-field-hosts :global(input.pr-8) { padding-right: calc(2rem + var(--kb-field-buttons)); }
  .kb-field-buttons {
    position: absolute;
    right: 0.375rem;
    top: 50%;
    transform: translateY(-50%);
    display: flex;
    flex-direction: row-reverse;
  }

  /* height: fill. The field area is a column, the node that fills takes what
     is left and never less than the band a collection has by default. */
  .kb-form-fills {
    display: flex;
    flex-direction: column;
  }
  :global(.kb-form-fill) {
    flex: 1 0 14rem;
    display: flex;
    flex-direction: column;
    min-height: 14rem;
  }
  :global(.kb-form-fill-page) {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .kb-phase-steps {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1.5rem;
    margin: 0 0 1rem;
    padding: 0;
    list-style: none;
    font-size: 0.8rem;
  }

  .kb-phase-step > span,
  .kb-phase-step > button {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0;
    border: none;
    background: none;
    color: var(--kb-text-subtle);
    font: inherit;
  }

  .kb-phase-step > button { cursor: pointer; }
  .kb-phase-step > button:hover { color: var(--kb-text); }
  .kb-phase-step.current > span { color: var(--kb-text); font-weight: 600; }

  .kb-phase-num {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.3rem;
    height: 1.3rem;
    border: 1px solid var(--kb-border);
    border-radius: 999px;
    font-size: 0.7rem;
  }

  .kb-phase-step.current .kb-phase-num {
    border-color: var(--kb-accent);
    background: var(--kb-accent);
    color: var(--kb-bg, #fff);
  }

  .kb-phase-step.done .kb-phase-num { border-color: var(--kb-accent); color: var(--kb-accent); }

  /* A bar, not a form: the read-only widgets lose their boxes and labels shrink */
  .kb-phase-summary {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 2rem;
    width: 100%;
    margin-bottom: 1rem;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--kb-border);
    border-radius: 0.375rem;
    background: var(--kb-surface-subtle);
    text-align: left;
    cursor: pointer;
  }

  .kb-phase-summary:hover { border-color: var(--kb-text-subtle); }
  .kb-phase-summary-field { min-width: 0; pointer-events: none; }
  .kb-phase-summary-field :global(label) { margin-bottom: 0; font-size: 0.7rem; color: var(--kb-text-subtle); }
  .kb-phase-summary-field :global(span) { padding: 0; border: none; background: none; }
  .kb-phase-summary-field :global(.text-danger) { display: none; }
</style>
