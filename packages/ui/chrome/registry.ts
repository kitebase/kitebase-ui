/**
 * Chrome component registry — id -> Svelte component.
 *
 * Known to the client (static for now; grows over time, later contributable by
 * plugins). Two families: framework built-ins (below) and, in future,
 * plugin-contributed components merged in at startup.
 *
 * `menu-tree` reuses the existing MenuSidebar; a component is just an atom
 * (rendering + its own data source), placed into an area by the composition.
 */
import type { Component } from 'svelte';

import MenuSidebar from '$kitebase/components/MenuSidebar.svelte';
import Logo from './components/Logo.svelte';
import Title from './components/Title.svelte';
import CurrentUser from './components/CurrentUser.svelte';
import HelpButton from './components/HelpButton.svelte';
import LoginLogout from './components/LoginLogout.svelte';
import Clock from './components/Clock.svelte';
import CurrentDate from './components/CurrentDate.svelte';
import StatusArea from './components/StatusArea.svelte';
import SideToggle from './components/SideToggle.svelte';
import MenuCollapse from './components/MenuCollapse.svelte';
import NewTab from './components/NewTab.svelte';
import ThemeToggle from './components/ThemeToggle.svelte';
import WorkArea from './components/WorkArea.svelte';
import WorkAreaSingle from './components/WorkAreaSingle.svelte';
import WorkAreaTabs from './components/WorkAreaTabs.svelte';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const registry: Record<string, Component<any>> = {
  logo: Logo,
  title: Title,
  help: HelpButton,
  'current-user': CurrentUser,
  'login-logout': LoginLogout,
  clock: Clock,
  'current-date': CurrentDate,
  'status-area': StatusArea,
  'menu-tree': MenuSidebar,
  'side-toggle': SideToggle,
  'menu-collapse': MenuCollapse,
  'new-tab': NewTab,
  'theme-toggle': ThemeToggle,
  'work-area': WorkArea,
  'work-area-single': WorkAreaSingle,
  'work-area-tabs': WorkAreaTabs,
  // Declared but not yet implemented (slots stay empty if referenced):
  //   'menu-dropdown', 'quickbar', 'tenant-badge', 'notifications', 'communications'
};
