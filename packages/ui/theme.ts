/**
 * The app's theme on the page: `client.theme` from /info, written on <html>
 * as --kb-theme-<key> and --kb-theme-dark-<key>, which theme.css turns into
 * the tokens of each palette.
 */

/** The colours a palette can declare. */
export interface ThemeColors {
  accent?: string;
  danger?: string;
  success?: string;
  warning?: string;
}

/** `client.theme`: a font family, the light colours, the dark ones. */
export interface Theme extends ThemeColors {
  font?: string;
  dark?: ThemeColors;
}

const COLORS: (keyof ThemeColors)[] = ['accent', 'danger', 'success', 'warning'];

function set(root: HTMLElement, name: string, value: string | undefined) {
  if (value) root.style.setProperty(name, value);
  else root.style.removeProperty(name);
}

/** Writes what the theme declares and clears the rest: undeclared is the default. */
export function applyTheme(theme: Theme | undefined, root: HTMLElement = document.documentElement) {
  set(root, '--kb-theme-font', theme?.font);
  for (const key of COLORS) {
    set(root, `--kb-theme-${key}`, theme?.[key]);
    set(root, `--kb-theme-dark-${key}`, theme?.dark?.[key]);
  }
}
