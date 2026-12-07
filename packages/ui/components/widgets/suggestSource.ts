/**
 * The calls behind the suggestions of a free-text field (suggest.ts has the
 * queries and the merge): read once when the field is entered, and the history
 * containing a text when the field asks for it.
 */
import { api } from '../../api/client';
import { curatedQuery, historyQuery, HISTORY_LIMIT, type Loaded, type SuggestSpec } from './suggest';

async function values(query: Record<string, unknown>, field: string): Promise<string[]> {
  const res = await api.endpoint('query', { format: 'records', query });
  if (res.status !== 'success' || !Array.isArray(res.data)) return [];
  return (res.data as Record<string, unknown>[])
    .map((r) => r[field])
    .filter((v): v is string => typeof v === 'string' && v !== '');
}

/** The suggestions of `model.field`, read once when the field is entered. */
export async function load(model: string, field: string, spec: SuggestSpec): Promise<Loaded> {
  const [table, history] = await Promise.all([
    spec.table ? values(curatedQuery(spec.table), spec.table.field) : Promise.resolve([]),
    spec.history ? values(historyQuery(model, field, spec.history), field) : Promise.resolve([]),
  ]);
  return {
    curated: [...(spec.list ?? []), ...table],
    history,
    full: history.length >= HISTORY_LIMIT,
  };
}

/** The history containing `text`, asked of the server. */
export function searchHistory(model: string, field: string, spec: SuggestSpec,
                              text: string): Promise<string[]> {
  return values(historyQuery(model, field, spec.history, text.trim()), field);
}
