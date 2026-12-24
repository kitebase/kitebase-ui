/**
 * dataform.types.ts — type definitions for DataForm and widget components.
 *
 * Step A: flat field list, local binding (source.data).
 * Step B: endpoint-driven (source.endpoint).
 * Step C: DB CRUD (source.model / source.id).
 */

export interface FormFieldChoice {
  value: unknown;
  label: string;
}

import type { Conditions } from './conditions';

// ── Field descriptor ───────────────────────────────────────────────────────

export interface FormField {
  name: string;
  label?: string;
  help?: string;
  widget?: string;           // explicit widget override
  type?: string;             // data type (for widget auto-resolution)
  required?: boolean;
  readonly?: boolean;
  placeholder?: string;
  choices?: FormFieldChoice[]; // for combobox with local data (Step A) or enum
  widget_props?: Record<string, unknown>;
  /**
   * A field of the form, not of the record: no column holds it, so it is
   * declared with its `type`. It lives in the draft (shown, validated, sent to
   * the proposals, read by `$record.x` in a collection's prefill) and never
   * goes out with a save.
   */
  transient?: boolean;
  /**
   * What leaving the field with a new value asks of the server: `endpoint` is
   * called with the fields in `pass`, and the fields in `apply` take the
   * values it answers (`onChange.ts`).
   */
  on_change?: OnChange;
  /**
   * Reactive properties, read again as the draft changes (`conditions.ts`):
   * shown, locked or required while the conditions hold.
   */
  visible_if?: Conditions;
  readonly_if?: Conditions;
  required_if?: Conditions;
  /** What the field can ask to be filled with, drawn as icons inside it. */
  buttons?: FieldButton[];
  // Layout
  same_row?: boolean;        // true → joins the previous field's row (inline)
  width?: number | string;   // px (number) or "30%" (string); absent → flex-1
  [key: string]: unknown;
}

/**
 * A button inside a text or a number field: the exchange rate of the day, the
 * name behind a VAT number. The keys are those of a button of the layout; with
 * `proposal` the answer fills the form. The first is the one F4 runs, and sits
 * at the end of the field, where a combobox has its arrow.
 */
export interface FieldButton {
  id: string;
  /** Shown on hover, and read by a screen reader. */
  label: string;
  icon?: string;
  endpoint: string;
  pass?: Record<string, unknown>;
  proposal?: boolean;
}

/** A recomputation the server makes when a field changes (`FormField.on_change`). */
export interface OnChange {
  endpoint: string;
  /** The fields of the draft sent, by name; the changed one when absent. */
  pass?: string[];
  /** The fields that take the values answered; every one answered when absent. */
  apply?: string[];
}

// Row grouping: fields on the same line (Phase 2)
export interface FormFieldRow {
  row: FormField[];
}

// Group: collapsible section with header (Phase 2)
export interface FormFieldGroup {
  group: string;
  collapsible?: boolean;
  fields: Array<FormField | FormFieldRow | FormFieldGroup>;
}

export type FormFieldEntry = FormField | FormFieldRow | FormFieldGroup;

// ── Source ─────────────────────────────────────────────────────────────────

export interface FormSource {
  // Mode 4: local binding — resolved by parent before passing to DataForm
  data?: Record<string, unknown>;
  // Mode 1: edit existing record
  // Mode 2: new record (id: null)
  model?: string;
  id?: unknown;
  defaults?: Record<string, unknown>;
  autofocus?: string;         // field name to focus on mount
  // Mode 3: endpoint-driven
  endpoint?: string;
  pass?: Record<string, unknown>;
  save_endpoint?: string;
}

// ── Actions ────────────────────────────────────────────────────────────────

export interface FormToolbarAction {
  id: string;
  label?: string;
  icon?: string;
  action?: string;
  confirm?: string;
  [key: string]: unknown;
}

export interface FormActions {
  toolbar?: Array<string | FormToolbarAction>;
}

// ── Policy ─────────────────────────────────────────────────────────────────

export interface FormPolicy {
  editable?: boolean;
  toolbar_position?: 'top' | 'bottom';
  button_align?: 'left' | 'right';
  button_style?: 'label' | 'icon' | 'icon-label';
}

// ── Layout engine node types ───────────────────────────────────────────────

/**
 * A field inside a column — width can be '30%', '80px', a number of px, or
 * omitted (fills what is left). A percentage is a share of the line with the
 * gap already taken out of it, so shares that add up to 100% fit on one line.
 */
export interface SectionField extends FormField {
  width?: string | number;
}

/** Zero-height flex item that forces the next field to a new row. YAML: `- filler:` */
export interface FillerField {
  filler: null;
}

export interface ColumnDef {
  /** Identity for the merge — without it a derived plugin can only append a column. */
  id?: string;
  fields: (SectionField | FillerField)[];
}

export interface SectionNode {
  type: 'section';
  id?: string;
  label?: string;
  border?: boolean;
  /** number → legacy uniform grid; ColumnDef[] → explicit column-first layout */
  columns?: number | ColumnDef[];
}

export interface HrNode {
  type: 'hr';
}

export interface LabelNode {
  type: 'label';
  text: string;
  style?: 'heading' | 'subheading' | 'normal';
}

export interface TabPage {
  /** Identity for the merge: a derived plugin refines *this* page by naming it. */
  id?: string;
  label: string;
  /** Collection id whose buffered row count is shown beside the label. */
  count?: string;
  layout: LayoutNode[];
}

export interface TabsNode {
  type: 'tabs';
  id?: string;
  pages: TabPage[];
  /**
   * `fill`: the tabs take the height the form has left below the nodes before
   * them, never less than a band, and a collection in a page fills the page.
   * The rows of a document get the window, the header keeps its size.
   */
  height?: 'fill';
}

/**
 * A collection edited inside its parent's form, buffered in the parent's
 * transaction. `model` and `fk` are facts of persistence — the table written and
 * the column that points back at the parent — while `view` only says how the rows
 * look. The row form defaults to `{model}_form`.
 */
export interface CollectionNode {
  type: 'collection';
  id: string;
  label?: string;
  model: string;
  fk: string;
  form?: string;
  domain?: unknown;
  defaults?: Record<string, unknown>;
  /** Initial values of a new row, `$record.x` read from the parent's draft; editable. */
  prefill?: Record<string, unknown>;
  /**
   * The column that keeps the order the reader gives the rows. Declared, the
   * rows move by hand (handle, Alt+Up / Alt+Down), are numbered 1, 2, 3 when
   * the tree is saved, and the row's form leaves the field out: the order is
   * the collection's to say, as the foreign key is.
   */
  sequence?: string;
  view?: Record<string, unknown>;
  /** Grid height: a CSS length, or `fill` to take what the container gives. */
  height?: string;
  /**
   * Shown and never written from here: rows the form only lists (the hours of
   * a task, written in their own form, whose rules a tree does not judge yet).
   */
  readonly?: boolean;
  /**
   * A proposal called when the rows change (confirmed, added, removed, moved)
   * and when the form opens: its patch fills fields of the form, the totals
   * under the rows. Changes in a row coalesce into one call, and an answer
   * overtaken by a newer one is dropped. Fields declared `transient` take the
   * values without making the form look changed.
   */
  on_rows_change?: { endpoint: string };
}

/**
 * A button in a form: it opens a **face of this buffer**, or it *does* something.
 *
 * Both faces are the same gesture at two depths of the buffer — `opens.type:
 * collection` opens a subtree, `opens.type: form` opens the record itself with
 * fewer fields — so both write where the form writes and the save stays at the
 * root. Reaching *another* record is deliberately not here: the FK widget already
 * carries that gesture (relations.md §19.1).
 */
export interface ButtonOpensCollection extends CollectionNode {}

export interface ButtonOpensForm {
  type: 'form';
  /** Page id of a form descriptor over the same record. */
  page: string;
}

export interface ButtonNode {
  type: 'button';
  id?: string;
  label: string;
  icon?: string;
  /** `true` → the collection this button opens; a string → that collection id. */
  count?: boolean | string;
  opens?: ButtonOpensCollection | ButtonOpensForm;
  /** The other family: an endpoint, with `$record.x` resolved against the draft. */
  endpoint?: string;
  pass?: Record<string, unknown>;
  /**
   * The endpoint is a proposal on the document as the form holds it, and its
   * patch comes back into the form. In the frame of a row it sees the whole
   * document, with that row as `current`, and the row takes what the patch says
   * of it: a line that balances the others.
   */
  proposal?: boolean;
}

export interface ColNode {
  type: 'col';
  id?: string;
  weight?: number;
  layout: LayoutNode[];
}

export interface RowNode {
  type: 'row';
  id?: string;
  children: ColNode[];
}

/**
 * A plugin's component in the layout (`component: activities.timeline`), for
 * what the record carries that is no field of it: its history, its files. It
 * gets the table and the id the form is on (none on a new record, until the
 * first save), the draft, and its own `props`.
 */
export interface PluginNode {
  type: 'plugin';
  id?: string;
  component: string;
  props?: Record<string, unknown>;
}

export type LayoutNode =
  FormField | SectionNode | HrNode | LabelNode | TabsNode | RowNode | CollectionNode | ButtonNode
  | PluginNode;

// ── Top-level descriptor ────────────────────────────────────────────────────

export interface FormDescriptor {
  type: 'form';
  title?: string;
  /**
   * Where a form asked for by an operation opens (the `form` step of
   * `applyResult`): a page on the stack, the default, or a dialog. A dialog
   * has no stack, so its lookups keep the list and lose "Search more…".
   */
  presentation?: 'page' | 'dialog';
  source?: FormSource;
  fields?: FormFieldEntry[];   // legacy flat list (backward compat)
  layout?: LayoutNode[];       // new layout engine — takes precedence over fields
  actions?: FormActions;
  policy?: FormPolicy;
  data_schema?: string;        // schema ID from plugin schemas: section
  /**
   * What this form does once it has saved, by mode: an action of the
   * `resultAction` vocabulary, with `$record.x` in `params` read from the saved
   * record. A reaction of the form, not a rule of the table: a write from
   * anywhere else does not trigger it.
   */
  on_saved?: { insert?: Record<string, unknown>; update?: Record<string, unknown> };
  /**
   * The form in steps: each phase draws some of the top nodes of `layout`, by
   * id. Without phases the form is drawn whole, as always.
   */
  phases?: FormPhase[];
  /**
   * Where a record of this form really opens: `type_id.form` reads the page
   * id from the row the foreign key points to (the form of a ledger entry's
   * type). The server resolves it (`get_page` with `record` or `values`).
   */
  form_from?: string;
  /**
   * What happens before a new record is shown: a step of fields alone
   * (`layout`), then a proposal (`endpoint`) that fills the record from them
   * and may name the form it goes on. Asked when inserting, never when editing.
   */
  on_new?: { layout?: LayoutNode[]; endpoint?: string };
  /**
   * Where a field's `help` is shown: on request, behind the "?" beside the
   * label (the default), or under the field, always. Inline is for a form whose
   * help is the point of it, a page of settings, where each value needs its
   * explanation in view.
   */
  help_display?: 'popover' | 'inline';
  [key: string]: unknown;
}

/** One step of a form: its nodes, what it shows once left, how it is left. */
export interface FormPhase {
  id: string;
  label?: string;
  /** Ids of top nodes of the layout. */
  nodes: string[];
  /** Fields shown, read only, in the bar the phase becomes once left behind. */
  summary?: string[];
  /** The step to the next phase: what the button says, and who judges it. */
  next?: { endpoint?: string; label?: string };
}

// ── Toolbar status ──────────────────────────────────────────────────────────

export type FormStatusType = 'info' | 'warning' | 'error' | 'success';

export interface FormStatus {
  message: string;
  type?: FormStatusType;
}

// ── Widget contract ─────────────────────────────────────────────────────────
// Implemented by every WidgetXxx.svelte.

export interface WidgetProps {
  value: unknown;
  onchange: (v: unknown) => void;
  onblur?: () => void;    // optional: called on blur for validation trigger
  readonly?: boolean;
  field: FormField;
}
