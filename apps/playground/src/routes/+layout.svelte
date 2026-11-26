<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import { authStore } from '$kitebase/auth/store.svelte';
	import { faviconOf } from '$kitebase/auth/host';

	let { children } = $props();
</script>

<svelte:head><link rel="icon" href={faviconOf(authStore.client, favicon)} /></svelte:head>
{@render children()}
