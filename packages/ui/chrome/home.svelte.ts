import { get } from 'svelte/store';
import type { StackInstance } from '../stack/stack.svelte';
import { mayLeave } from '../stack/unsaved';
import { tabs } from './tabs';

/**
 * The home: the page the menu declares as `home_page`, shown in the work area
 * when the stack is empty. MenuSidebar learns it from `get_menu`; the logo and
 * the title go back to it by clearing the stack.
 */
export const home = $state<{ page: string | null }>({ page: null });

/** Empty a stack, asking first when it holds unsaved changes. False: it stays. */
export async function leaveStack(stack: StackInstance): Promise<boolean> {
  if (!(await mayLeave(get(stack).map((page) => page.id)))) return false;
  stack.clear();
  return true;
}

/** Show the home: over the tabs, which stay open, or in place of the only stack. */
export async function goHome(stack: StackInstance): Promise<void> {
  if (get(tabs).enabled) tabs.activate(null);
  else await leaveStack(stack);
}
