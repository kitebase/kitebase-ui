<script lang="ts">
  import { ChevronsDownUp, ChevronsUpDown } from '@lucide/svelte';
  import { _ } from '$kitebase/i18n';
  import { layout } from '../layout.svelte';

  // Folds or unfolds every group of the menu tree. Shown only while there is
  // a tree with groups to fold, and the side area holding it is open.
  const tree = $derived(layout.tree);
  const label = $derived(tree?.anyExpanded ? _('Collapse all') : _('Expand all'));
</script>

{#if tree?.hasGroups && layout.sideOpen}
  <button type="button" class="kb-menu-collapse" onclick={() => tree.toggleAll()}
          title={label} aria-label={label}>
    {#if tree.anyExpanded}<ChevronsDownUp class="h-4 w-4" />{:else}<ChevronsUpDown class="h-4 w-4" />{/if}
  </button>
{/if}

<style>
  .kb-menu-collapse {
    display: inline-flex;
    border: 0;
    background: none;
    padding: 0.125rem;
    color: var(--kb-text-muted);
    cursor: pointer;
  }
  .kb-menu-collapse:hover {
    color: var(--kb-text);
  }
</style>
