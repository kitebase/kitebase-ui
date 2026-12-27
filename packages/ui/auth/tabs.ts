/**
 * The token is one for every tab of the browser, and each request reads it: what
 * another tab changes (the working date, the user) is already what this one
 * works with. These rules say what changed, so that the screen can follow.
 *
 * Pure: no Svelte, no browser globals, so the rules are tested on their own.
 */
import type { UserContext } from '../api/types';

export type ContextChange = 'user' | 'date' | null;

/** What the person at this tab has to be told, going from one context to the other. */
export function contextChange(
  before: UserContext,
  after: UserContext,
  today: string
): ContextChange {
  if (before.id !== after.id) return 'user';
  return (before.op_date ?? today) !== (after.op_date ?? today) ? 'date' : null;
}
