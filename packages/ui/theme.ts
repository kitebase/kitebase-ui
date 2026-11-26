/**
 * The app's theme on the page: `client.theme` from /info sets the tokens
 * theme.css defines (theme.css says which, and what follows from them).
 */

/** The keys of `client.theme`, each the token it sets. */
export interface Theme {
  font?: string;
  accent?: string;
  danger?: string;
  success?: string;
  warning?: string;
}

const THEME_KEYS: (keyof Theme)[] = ['font', 'accent', 'danger', 'success', 'warning'];

/**
 * Sets the theme's tokens on <html>, where theme.css defines them: what is
 * derived from them there (the accent's shades) follows. A key the theme
 * does not carry goes back to the default.
 */
export function applyTheme(theme: Theme | undefined, root: HTMLElement = document.documentElement) {
  for (const key of THEME_KEYS) {
    const value = theme?.[key];
    if (value) root.style.setProperty(`--kb-${key}`, value);
    else root.style.removeProperty(`--kb-${key}`);
  }
}
