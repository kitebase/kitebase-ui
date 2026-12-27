<script lang="ts">
  import { SquareArrowOutUpRight } from '@lucide/svelte';
  import { resolve } from '$app/paths';
  import { _ } from '$kitebase/i18n';

  // Opens the app's home in another browser tab, to work on two things at once.
  // `_blank`, since a named target would reuse the same tab; `noopener`, so the
  // new tab starts with a sessionStorage of its own instead of a copy.
  const label = $derived(_('Open a new tab'));
</script>

<button type="button" class="kb-new-tab" onclick={() => window.open(resolve('/app'), '_blank', 'noopener')}
        title={label} aria-label={label}>
  <SquareArrowOutUpRight class="h-4 w-4" />
</button>

<style>
  .kb-new-tab {
    display: inline-flex;
    border: 0;
    background: none;
    padding: 0.125rem;
    color: var(--kb-text-muted);
    cursor: pointer;
  }
  .kb-new-tab:hover {
    color: var(--kb-text);
  }
</style>
