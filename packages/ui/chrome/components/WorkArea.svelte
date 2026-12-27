<script lang="ts">
  import { authStore } from '../../auth/store.svelte';
  import WorkAreaSingle from './WorkAreaSingle.svelte';
  import WorkAreaTabs from './WorkAreaTabs.svelte';

  // The Desktop work-area as the application wants it (`client.tabs` in its
  // config.yaml). A chrome that has to be one or the other names the variant.
</script>

{#if authStore.client?.tabs === false}<WorkAreaSingle />{:else}<WorkAreaTabs />{/if}
