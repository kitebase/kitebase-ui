<script lang="ts">
  import { PanelLeftClose, PanelLeftOpen } from '@lucide/svelte';
  import { _ } from '$kitebase/i18n';
  import { layout } from '../layout.svelte';

  // Opens and closes the side area of the blueprint, wherever the composition
  // places the button: the blueprint reads the same state.
  const label = $derived(layout.sideOpen ? _('Hide menu') : _('Show menu'));
</script>

<button type="button" class="kb-side-toggle" onclick={() => layout.toggleSide()}
        title={label} aria-label={label} aria-pressed={!layout.sideOpen}>
  {#if layout.sideOpen}<PanelLeftClose class="h-4 w-4" />{:else}<PanelLeftOpen class="h-4 w-4" />{/if}
</button>

<style>
  .kb-side-toggle {
    display: inline-flex;
    border: 0;
    background: none;
    padding: 0.125rem;
    color: var(--kb-text-muted);
    cursor: pointer;
  }
  .kb-side-toggle:hover {
    color: var(--kb-text);
  }
</style>
