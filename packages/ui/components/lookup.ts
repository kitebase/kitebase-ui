/**
 * The page a foreign key field picks from ("Search more…").
 *
 * The page is declared (`lookup.page` on the field) or it is the list of the
 * target table, `{table}_list` in lower case like `{model}_form`. There is no
 * `_lookup` naming convention: a dedicated page is named, not guessed.
 * `lookup.page: false` means there is none, and the server sets it when the
 * user may not open the page: the drop-down stays, "Search more…" goes.
 */
import type { ViewDescriptor } from './dataview.types';
import { OPERATOR_ARITY, type RuleOperator, type RuleRow } from './dataview.rules';
import { resolveRecordTokens } from './record';

export function lookupPageId(field: object, table: string): string | null {
  const lookup = (field as { lookup?: { page?: unknown } }).lookup;
  if (lookup?.page === false) return null;
  return typeof lookup?.page === 'string' && lookup.page
    ? lookup.page
    : `${table.toLowerCase()}_list`;
}

/**
 * The list a picker shows, taken from a page descriptor: its table view as
 * written — joins, columns, order, navigator commands — with the navigator in
 * lookup mode. Side panels are not taken: a picker is the list and nothing
 * else. Null when the page holds no table view, so the caller falls back.
 */
export function pickerView(page: unknown): ViewDescriptor | null {
  const content = (page as { content?: Record<string, unknown> } | null)?.content;
  if (!content || content.type !== 'table') return null;
  const navigator = (content.navigator ?? {}) as Record<string, unknown>;
  return { ...content, navigator: { ...navigator, mode: 'lookup' } } as ViewDescriptor;
}

/**
 * The initial filter of a field's search, `lookup.filters`, read from the draft.
 *
 * A filter and not a constraint: the drop-down applies it, "Search more…"
 * starts from it as rules the user may remove. Field by field, all together:
 * a value is an equality, `[op, value]` another operator (`roles: [has,
 * $record.role]`, the roles being a set). `$record.x` is read from what the
 * form shows, and a condition whose value is still empty falls: with no town
 * chosen, every person is offered.
 */
export function lookupFilters(field: object, record: Record<string, unknown>): Record<string, unknown> {
  const declared = (field as { lookup?: { filters?: Record<string, unknown> } }).lookup?.filters;
  const resolved: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(declared ?? {})) {
    const op = operatorOf(v);
    const value = resolveRecordTokens({ v: op ? (v as unknown[])[1] : v }, record).v;
    if (value == null || value === '') continue;
    resolved[k] = op ? [op, value] : value;
  }
  return resolved;
}

/** The operator of a filter written `[op, value]`, null for an equality. */
function operatorOf(v: unknown): RuleOperator | null {
  return Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && v[0] in OPERATOR_ARITY
    ? (v[0] as RuleOperator)
    : null;
}

/** The filters as querybuilder conditions, for the drop-down's query. */
export function filterConditions(filters: Record<string, unknown>): Record<string, unknown>[] {
  return Object.entries(filters).map(([k, v]) => {
    const op = operatorOf(v);
    return op ? { column: k, op, value: (v as unknown[])[1] } : { [k]: v };
  });
}

/** The filters as the rules a list starts from, which the user can remove. */
export function filterRules(filters: Record<string, unknown>): RuleRow[] {
  return Object.entries(filters).map(([field, v]) => {
    const op = operatorOf(v) ?? 'eq';
    let value = op === 'eq' ? v : (v as unknown[])[1];
    if (OPERATOR_ARITY[op] === 'many' && !Array.isArray(value)) value = [value];
    return { rule: { field, op, value }, join: 'and' };
  });
}
