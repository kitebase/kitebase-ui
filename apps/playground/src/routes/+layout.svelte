<script lang="ts">
	import './layout.css';
	import favicon from '#lib/assets/favicon.svg';
	import { authStore } from '$kitebase/auth/store.svelte';
	import { faviconOf } from '$kitebase/auth/host';
	import { applyTheme } from '$kitebase/theme';

	let { children } = $props();

	// The app's theme (`client.theme`, from /info) on every page, login included
	$effect(() => applyTheme(authStore.client?.theme));
</script>

<svelte:head><link rel="icon" href={faviconOf(authStore.client, favicon)} /></svelte:head>
{@render children()}
