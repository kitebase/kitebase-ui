/**
 * The tabs of the work area: one work each, with a stack of its own.
 *
 * A tab lives as long as its stack has pages: it closes from its handle or by
 * going back past its first page, and with none left the work area shows the
 * home. The home is not a tab: it is what is seen when no tab is active, or in
 * a blank one, opened to choose from there.
 *
 * `enabled` is false until a work area with tabs is mounted: the menu, the logo
 * and the guide then keep to the single global stack.
 */
import { get, writable } from 'svelte/store';
import { createStack, type StackInstance } from '../stack/stack.svelte';

export interface Tab {
  id: string;
  /** The menu entry it was opened from; none for a blank one, or one a result opened. */
  key: string | null;
  label: string;
  /** On the home, waiting for something to be opened in it. */
  blank: boolean;
  /** Tells apart the tabs with the same label: 1 is not shown. */
  n: number;
  stack: StackInstance;
}

export interface TabsState {
  enabled: boolean;
  list: Tab[];
  /** The tab in front; null shows the home. */
  active: string | null;
}

type Push = StackInstance['push'];

export function createTabs(max = 10) {
  const state = writable<TabsState>({ enabled: false, list: [], active: null });
  let counter = 0;

  const activeTab = (): Tab | null => {
    const { list, active } = get(state);
    return list.find((t) => t.id === active) ?? null;
  };

  function activate(id: string | null): void {
    state.update((s) => ({ ...s, active: s.list.some((t) => t.id === id) ? id : null }));
  }

  function numberFor(label: string, list: Tab[]): number {
    const taken = new Set(list.filter((t) => t.label === label).map((t) => t.n));
    let n = 1;
    while (taken.has(n)) n += 1;
    return n;
  }

  function add(tab: Tab): void {
    state.update((s) => ({
      ...s, active: tab.id, list: [...s.list, { ...tab, n: numberFor(tab.label, s.list) }],
    }));
  }

  /** Out of the bar; the one beside it takes the front. */
  function remove(id: string): void {
    state.update((s) => {
      const at = s.list.findIndex((t) => t.id === id);
      if (at < 0) return s;
      const list = s.list.filter((t) => t.id !== id);
      const active = s.active === id ? (list[at] ?? list[at - 1])?.id ?? null : s.active;
      return { ...s, list, active };
    });
  }

  function create(key: string | null, label: string, blank = false): Tab {
    const tab: Tab = { id: `tab-${(counter += 1)}`, key, label, blank, n: 1, stack: createStack() };
    add(tab);
    let depth = 0;
    tab.stack.subscribe((pages) => {
      const was = depth;
      depth = pages.length;
      if (was > 0 && depth === 0) remove(tab.id);
      // A form that was the only page, saved, may open something after closing:
      // its tab is gone, and what it opens needs one.
      else if (was === 0 && depth > 0 && !get(state).list.some((t) => t.id === tab.id)) {
        add({ ...tab, blank: false });
      }
    });
    return tab;
  }

  /** The tab in front when it is blank, taken by what opens now. */
  function takeBlank(key: string | null, label: string): Tab | null {
    const tab = activeTab();
    if (!tab?.blank) return null;
    state.update((s) => {
      const n = numberFor(label, s.list.filter((t) => t.id !== tab.id));
      return { ...s, list: s.list.map((t) => (t.id === tab.id ? { ...t, key, label, n, blank: false } : t)) };
    });
    return tab;
  }

  const full = () => get(state).list.length >= max;

  return {
    subscribe: state.subscribe,
    max,
    activate,
    activeTab,

    enable(enabled: boolean): void {
      state.update((s) => ({ ...s, enabled }));
    },

    /**
     * Open a menu entry, never over other work: in the blank tab in front, or
     * back on the tab of the same entry when it is still on its first page, or
     * in a new one. `copy` asks for another tab in any case. False: no room.
     */
    open(entry: { key: string; label: string }, page: Parameters<Push>, copy = false): boolean {
      const blank = takeBlank(entry.key, entry.label);
      if (blank) {
        blank.stack.push(...page);
        return true;
      }
      const same = copy ? undefined
        : get(state).list.find((t) => t.key === entry.key && t.stack.length === 1);
      if (same) {
        activate(same.id);
        return true;
      }
      if (full()) return false;
      create(entry.key, entry.label).stack.push(...page);
      return true;
    },

    /** A tab on the home, to choose from there; one at a time. False: no room. */
    blank(): boolean {
      const open = get(state).list.find((t) => t.blank);
      if (open) activate(open.id);
      else if (full()) return false;
      else create(null, '', true);
      return true;
    },

    /**
     * Close a tab from its handle. Its pages are popped one by one, so whoever
     * waits for the answer of one hears that there is none.
     */
    close(id: string): void {
      const tab = get(state).list.find((t) => t.id === id);
      if (!tab) return;
      for (let left = tab.stack.length; left > 0; left -= 1) tab.stack.pop();
      remove(id);
    },

    /**
     * The stack seen by what has no tab: the home page, a menu operation. What
     * they push gets a tab, past `max` too: a result must not be lost.
     */
    opener(label = ''): StackInstance {
      const none = createStack();
      return {
        subscribe: none.subscribe,
        push(component, props = {}, onReturn) {
          const name = (typeof props.title === 'string' && props.title) || label;
          const tab = takeBlank(null, name) ?? create(null, name);
          return tab.stack.push(component, props, onReturn);
        },
        pop() {},
        clear() {},
        get length() { return 0; },
      };
    },
  };
}

export const tabs = createTabs();
