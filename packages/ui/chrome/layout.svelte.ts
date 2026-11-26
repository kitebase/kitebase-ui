/**
 * The shape of the chrome the user chooses: for now whether the side area of
 * the blueprint is open. A preference of the device (a narrow screen hides it,
 * a wide one keeps it), so it lives in localStorage and not on the server.
 */
const KEY = 'kb.chrome.side';

/**
 * What the menu tree lends to a button outside it (`menu-collapse`): the
 * button sits wherever the composition puts it, the groups stay the tree's.
 */
export interface TreeControl {
  readonly hasGroups: boolean;
  readonly anyExpanded: boolean;
  toggleAll(): void;
}

function initialSide(): boolean {
  if (typeof localStorage === 'undefined') return true;
  return localStorage.getItem(KEY) !== 'closed';
}

class ChromeLayout {
  sideOpen = $state(initialSide());
  /** The tree on screen, if any: raw, so its getters stay the tree's own. */
  tree = $state.raw<TreeControl | null>(null);

  toggleSide() {
    this.sideOpen = !this.sideOpen;
    if (typeof localStorage === 'undefined') return;
    if (this.sideOpen) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'closed');
  }
}

export const layout = new ChromeLayout();
