/**
 * The reactive properties of a form: `visible_if`, `readonly_if`,
 * `required_if`, read again whenever the draft changes.
 *
 * A condition looks at the draft or at the mode of the form:
 *
 *     visible_if: { field: payment_method, value: BT }      # a value of the draft
 *     visible_if: { field: kind, value: [a, b] }            # one of these values
 *     readonly_if: { mode: edit }                           # insert | edit
 *     required_if: [{ field: a, value: x }, { mode: insert }]   # all of them
 *
 * They are pure: they show, lock or require, and never write. What a change
 * writes into other fields is an event (`on_change`). `visible_if` goes on any
 * node of the layout, a field, a button, a section, a tab page; the other two
 * on fields. Neither is a rule of the data: the server judges a save on its
 * own rules, which hold for every port.
 */
import type { LayoutNode } from './dataform.types';

export type FormMode = 'insert' | 'edit';

export type Condition =
  | { field: string; value: unknown }
  | { mode: FormMode };

export type Conditions = Condition | Condition[] | undefined;

export interface ConditionContext {
  record: Record<string, unknown>;
  mode: FormMode;
}

/** Whether every condition holds; false when none is declared. */
export function holds(conditions: Conditions, ctx: ConditionContext): boolean {
  if (!conditions) return false;
  const list = Array.isArray(conditions) ? conditions : [conditions];
  return list.length > 0 && list.every((c) => holdsOne(c, ctx));
}

function holdsOne(c: Condition, ctx: ConditionContext): boolean {
  if ('mode' in c) return c.mode === ctx.mode;
  const actual = ctx.record[c.field] ?? null;
  const wanted = Array.isArray(c.value) ? c.value : [c.value];
  return wanted.some((w) => (w ?? null) === actual);
}

/** A node is shown unless its `visible_if` is declared and does not hold. */
export function isShown(node: object, ctx: ConditionContext): boolean {
  const conditions = (node as { visible_if?: Conditions }).visible_if;
  return !conditions || holds(conditions, ctx);
}

/**
 * The fields the layout hides now: by their own `visible_if` or by that of a
 * node they sit in. A hidden field is out of the validation; its value stays
 * in the draft, and what empties it is an event, not its being hidden.
 */
export function hiddenFields(nodes: LayoutNode[], ctx: ConditionContext): Set<string> {
  const hidden = new Set<string>();
  const walk = (items: unknown[], parentShown: boolean) => {
    for (const item of items as Record<string, unknown>[]) {
      if (!item || typeof item !== 'object') continue;
      const shown = parentShown && isShown(item, ctx);
      if (typeof item.name === 'string' && !shown) hidden.add(item.name);
      if (Array.isArray(item.columns)) {
        for (const col of item.columns as { fields?: unknown[] }[]) walk(col.fields ?? [], shown);
      }
      if (Array.isArray(item.fields)) walk(item.fields, shown);
      if (Array.isArray(item.children)) {
        for (const col of item.children as Record<string, unknown>[]) {
          walk(col.layout as unknown[] ?? [], shown && isShown(col, ctx));
        }
      }
      if (Array.isArray(item.pages)) {
        for (const page of item.pages as Record<string, unknown>[]) {
          walk(page.layout as unknown[] ?? [], shown && isShown(page, ctx));
        }
      }
    }
  };
  walk(nodes, true);
  return hidden;
}
