/**
 * The shape of the chrome the user chooses: whether the side area of the
 * blueprint is open, and the light or dark palette. Preferences of the device
 * (a narrow screen hides the menu, a dim room wants the dark), so they live in
 * localStorage and not on the server.
 *
 * The palette is the `data-theme` attribute of <html>, which theme.css reads.
 * app.html sets it before the first paint, from the same key, so the page
 * never flashes light; here it only follows the user's switch.
 */
const KEY = 'kb.chrome.side';
export const THEME_KEY = 'kb.chrome.theme';

/**
 * What the menu tree lends to a button outside it (`menu-collapse`): the
 * button sits wherever the composition puts it, the groups stay the tree's.
 */
export interface TreeControl {
  readonly hasGroups: boolean;
  readonly anyExpanded: boolean;
  toggleAll(): void;
}

function initialDark(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.theme === 'dark';
}

function initialSide(): boolean {
  if (typeof localStorage === 'undefined') return true;
  return localStorage.getItem(KEY) !== 'closed';
}

class ChromeLayout {
  sideOpen = $state(initialSide());
  dark = $state(initialDark());
  /** The tree on screen, if any: raw, so its getters stay the tree's own. */
  tree = $state.raw<TreeControl | null>(null);

  toggleSide() {
    this.sideOpen = !this.sideOpen;
    if (typeof localStorage === 'undefined') return;
    if (this.sideOpen) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'closed');
  }

  toggleDark() {
    this.dark = !this.dark;
    if (this.dark) document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
    if (typeof localStorage === 'undefined') return;
    if (this.dark) localStorage.setItem(THEME_KEY, 'dark');
    else localStorage.removeItem(THEME_KEY);
  }
}

export const layout = new ChromeLayout();
