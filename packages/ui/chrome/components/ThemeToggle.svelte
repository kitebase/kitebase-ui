<script lang="ts">
  import { Moon, Sun } from '@lucide/svelte';
  import { _ } from '$kitebase/i18n';
  import { layout } from '../layout.svelte';

  // Switches between the light and the dark palette of theme.css.
  const label = $derived(layout.dark ? _('Light theme') : _('Dark theme'));
</script>

<button type="button" class="kb-theme-toggle" onclick={() => layout.toggleDark()}
        title={label} aria-label={label} aria-pressed={layout.dark}>
  {#if layout.dark}<Sun class="h-4 w-4" />{:else}<Moon class="h-4 w-4" />{/if}
</button>

<style>
  .kb-theme-toggle {
    display: inline-flex;
    border: 0;
    background: none;
    padding: 0.125rem;
    color: var(--kb-text-muted);
    cursor: pointer;
  }
  .kb-theme-toggle:hover {
    color: var(--kb-text);
  }
</style>
