<script lang="ts">
  import { onMount } from 'svelte';
  import { formatLocale } from '$kitebase/i18n';

  // Client-side clock: the browser's day, not the working date (CurrentDate).
  let now = $state(new Date());

  onMount(() => {
    const id = setInterval(() => (now = new Date()), 30_000);
    return () => clearInterval(id);
  });

  const label = $derived(
    now.toLocaleDateString(formatLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' })
  );
</script>

<span class="kb-clock">{label}</span>

<style>
  .kb-clock {
    font-size: 0.8rem;
    color: var(--kb-text-muted);
    font-variant-numeric: tabular-nums;
  }
</style>
