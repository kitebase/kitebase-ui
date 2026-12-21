import type { When } from './commandWhen';
/**
 * dataview.types.ts — shared type definitions for DataView and related components.
 *
 * Centralised here to avoid circular imports between DataView.svelte,
 * DataViewNavigator.svelte, DataViewTable.svelte, and dataview.query.ts.
 */

import type { ColumnTone } from './tone';
import type { Preset } from './dataview.presets';

export interface ViewSource {
  model?: string;
  endpoint?: string;
  joins?: Array<string | Record<string, unknown>>;
  where?: unknown[];
  filters?: unknown;
  /**
   * Permanent WHERE of the view, always ANDed with `filters`. Same syntax as
   * `filters`. What separates the two is who may change them: `filters` is the
   * starting point of a query the user can rework, `domain` is what the view
   * *is* — the customers list shows customers, and there is no "show all".
   */
  domain?: unknown;
  /**
   * Where the page that declares the domain keeps it, stamped by the server.
   * With it the query names the list and the server applies the domain from
   * its own descriptor; the client sends only the trigger values it names.
   */
  list_scope?: string;
  /** Initial values for records created from this view (see DataForm). */
  defaults?: Record<string, unknown>;
  order_by?: string[];
  group_by?: string[];
  limit?: number;
  [key: string]: unknown;
}

/**
 * A list column as the YAML writes it: lowercase with underscores, like every
 * other key. DataView turns it into Tabulator's names (minWidth, hozAlign,
 * formatterParams), which stay inside the grid.
 */
export interface ViewColumn {
  field: string;           // QB select expression or plain field name
  title?: string;
  width?: number | string;
  min_width?: number;
  max_width?: number;
  align?: 'left' | 'center' | 'right';
  formatter?: 'date' | 'datetime' | 'time' | string;
  formatter_params?: Record<string, unknown>;
  /** A media column: the named rendition its cells show (`thumb`). */
  variant?: string;
  /** The tone of this column's value (components/tone.ts): its cell, a card's ribbon. */
  tone?: ColumnTone;
  visible?: boolean;
  frozen?: boolean;
  [key: string]: unknown;
}

export interface ViewActions {
  toolbar?: string[];
  row?: Array<Record<string, unknown>>;
  commands?: Array<Record<string, unknown>>;
}

export interface ViewPolicy {
  selection?: boolean;
  editable?: boolean;
  user_customizable?: boolean;
}

export interface ViewTreeConfig {
  parent_field?: string;
  child_field?: string;
  start_expanded?: boolean;
}

export interface CommandItem {
  id: string;
  /** What the command is called; default its id as words: `print_balance` is "Print balance". */
  label?: string;
  icon?: string;       // lucide name, for a promoted button
  scope?: 'row' | 'selection' | 'global';
  /**
   * Every command lives in the navigator's [⚡] menu; `toolbar: true` also
   * promotes it to a button of its own, for the gesture a view is used for.
   */
  toolbar?: boolean;
  /** One key that runs it while the grid has the focus — shown as "(A)". */
  key?: string;
  endpoint?: string;   // endpoint to call when activated
  /** `view`: the call also carries the rows on screen, in order, as `view_ids`. */
  rows?: 'view';
  params?: Record<string, unknown>;  // sent along with the view's context
  /** Shows the command only for a row that satisfies it (`commandWhen.ts`). */
  when?: When;
  [key: string]: unknown;
}

export interface NavigatorConfig {
  form_id?: string;    // default: {model.lower()}_form
  handler?: string;    // view_handler chain name
  show?: string[];     // add to defaults
  hide?: string[];     // remove from defaults
  commands?: CommandItem[];
  /**
   * Internal only — set programmatically, never from YAML.
   *   lookup   — picking a record for a caller (FK picker)
   *   batch    — accept/cancel over computed rows (wizard steps)
   *   buffered — the rows belong to an aggregate: the gestures are emitted as
   *              events and whoever owns the buffer performs them
   */
  mode?: 'browser' | 'lookup' | 'readonly' | 'batch' | 'buffered';
}

/**
 * A card of the `cards` renderer. Every name is the key of a column of the
 * view (its alias, else its last segment): the card shows what the query
 * already brought, and an image comes in the variant its column names.
 */
export interface CardConfig {
  image?: string;
  title?: string;
  subtitle?: string;
  /** Further columns, each with its title. */
  details?: string[];
  /** A column whose value shows in a band, in that column's tone. */
  ribbon?: string;
}

export interface ViewDescriptor {
  type: 'table' | 'tree' | 'kanban' | 'cards' | string;
  title?: string;
  source?: ViewSource;
  columns?: ViewColumn[];
  actions?: ViewActions;
  policy?: ViewPolicy;
  tree?: ViewTreeConfig;
  navigator?: boolean | NavigatorConfig;
  /**
   * Rules the view opens with, which the user sees in the filter panel and can
   * change or remove: unlike `source.filters`, a starting point and not a
   * limit. `[{field: returned_on, op: empty}]`; joined by AND.
   */
  rules?: Array<{ field: string; op: string; value?: unknown }>;
  /**
   * Prepared filters, offered by the filter button: a name and the conditions
   * it adds, with a form when it has parameters (dataview.presets.ts).
   */
  presets?: Preset[];
  /** The preset in force when the view opens, by id. */
  preset?: string;
  /** The renderers the toolbar switches between (`[table, cards]`); the view opens in `type`. */
  allow_views?: string[];
  /** What a card shows, by the key of a column of the view (`cards`, `kanban`). */
  card?: CardConfig;
  /**
   * The board (`kanban`): `sum`, the column whose total heads each column;
   * `folded`, the values whose columns start folded, when the values are the
   * code's own (`choices`). Values that are rows of a table say it themselves,
   * in the column the table's `state` names as `folded`.
   * `within_filters` narrows the values offered above a board that shows one
   * value of `within` at a time (`{state: [in, [planned, active]]}`): the
   * same conditions as a lookup's `filters`, on the table `within` points to.
   */
  kanban?: { sum?: string; folded?: unknown[]; within_filters?: Record<string, unknown> };
  data_schema?: string;  // schema ID from plugin schemas: section
  [key: string]: unknown;
}

/** The name of a command: its label, or its id as words, capitalised. */
export function commandLabel(cmd: CommandItem): string {
  if (cmd.label) return cmd.label;
  const words = cmd.id.replace(/_+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
