/**
 * The suggestions of a free-text field (`suggest:` on the column, resolved by
 * the server in `kitebase/suggest.py`): values offered while typing, never a
 * constraint.
 *
 * The curated values (a list in the model, the rows of a table) come first, in
 * their order; the column's own history follows, most frequent first, counted
 * over a recent window when the column names its date. They are read once,
 * when the field is entered, and filtered here while typing: a query of a few
 * milliseconds per form opened, always fresh. Only when the history read is
 * full and the text leaves almost nothing does a filtered query go out.
 *
 * Here the queries and the merge, pure; the calls are in suggestSource.ts.
 */
export interface SuggestSpec {
  list?: string[];
  table?: { model: string; field: string; order?: string };
  history?: { date?: string; days?: number };
}

/** How many values of the history a field reads, and how many it shows. */
export const HISTORY_LIMIT = 300;
export const SHOWN = 15;
/** Below this many matches in a full history, the text goes to the server. */
const FEW = 5;

type Query = Record<string, unknown>;

/** The ISO date `days` before `today`. */
export function since(days: number, today: Date = new Date()): string {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * The values `model.field` holds, most frequent first: grouped and counted by
 * the database, over the window of `history` when it has one, containing
 * `text` when it is given.
 */
export function historyQuery(model: string, field: string, history: SuggestSpec['history'],
                             text = '', today: Date = new Date()): Query {
  const conditions: Record<string, unknown>[] = [
    { [field]: ['isnotnull', null] },
    { [field]: ['ne', ''] },
  ];
  if (history?.date && history.days) {
    conditions.push({ [history.date]: ['ge', since(history.days, today)] });
  }
  if (text) conditions.push({ [field]: ['ilike', `%${text}%`] });
  return {
    table: model,
    select: [field, `count(${field}) as n`],
    filters: { conditions },
    group_by: [field],
    order_by: [{ column: `count(${field})`, direction: 'desc' }],
    limit: HISTORY_LIMIT,
  };
}

/** The curated values of a table, in the order of its key. */
export function curatedQuery(table: NonNullable<SuggestSpec['table']>): Query {
  return {
    table: table.model,
    select: [table.field],
    ...(table.order ? { order_by: [table.order] } : {}),
    limit: HISTORY_LIMIT,
  };
}

/**
 * What the field shows for `text`: the curated values, then the history,
 * each once, those containing the text whatever the case, at most `max`.
 */
export function merge(curated: string[], history: string[], text: string,
                      max = SHOWN): string[] {
  const wanted = text.trim().toLowerCase();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of [...curated, ...history]) {
    if (!value || seen.has(value)) continue;
    seen.add(value);
    if (wanted && !value.toLowerCase().includes(wanted)) continue;
    out.push(value);
    if (out.length >= max) break;
  }
  return out;
}

export interface Loaded {
  curated: string[];
  history: string[];
  /** The history read stopped at its limit: rarer values are on the server. */
  full: boolean;
}

/** Whether `text` should be asked of the server: few matches in a full history. */
export function wantsServer(loaded: Loaded, text: string): boolean {
  return loaded.full && text.trim() !== '' &&
    merge(loaded.curated, loaded.history, text).length < FEW;
}
