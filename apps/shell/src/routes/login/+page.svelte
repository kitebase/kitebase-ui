<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { authStore } from '$kitebase/auth/store.svelte';
  import { iconOf } from '$kitebase/auth/host';
  import { layout } from '$kitebase/chrome/layout.svelte';

  // The app's name and texts, from /info: readable before signing in.
  const title = $derived(authStore.client?.title || 'Kitebase');
  const signin = $derived(authStore.client?.signin ?? {});
  const icon = $derived(iconOf(authStore.client, layout.dark));

  let username = $state('');
  let password = $state('');

  // With a host login (client.login) the form is never shown: the host's
  // login page is the only one.
  let showForm = $state(false);

  onMount(async () => {
    if (await authStore.start()) goto(resolve('/'));
    else if (authStore.hostLogin) authStore.toLogin();
    else showForm = true;
  });

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    const ok = await authStore.login({ username, password });
    if (ok) goto(resolve('/'));
  }
</script>

{#if showForm}
  <div class="flex min-h-screen items-center justify-center bg-kb-surface">
    <div class="w-full max-w-sm rounded-lg border border-kb-border bg-kb-bg p-8 shadow-sm">
      {#if icon}
        <img src={icon} alt="" class="mb-4 h-12 w-auto max-w-full" />
      {/if}
      <h1 class="text-2xl font-semibold text-kb-text-strong" class:mb-6={!signin.subtitle}>{title}</h1>
      {#if signin.subtitle}
        <p class="mb-6 text-sm text-kb-text-muted">{signin.subtitle}</p>
      {/if}

      <form onsubmit={handleSubmit} class="space-y-4">
        <div>
          <label for="username" class="mb-1 block text-sm font-medium text-kb-text">Username</label>
          <input
            id="username"
            type="text"
            bind:value={username}
            required
            autocomplete="username"
            class="input"
          />
        </div>

        <div>
          <label for="password" class="mb-1 block text-sm font-medium text-kb-text">Password</label>
          <input
            id="password"
            type="password"
            bind:value={password}
            required
            autocomplete="current-password"
            class="input"
          />
        </div>

        {#if authStore.error}
          <p class="rounded-md bg-kb-danger-subtle px-3 py-2 text-sm text-danger">{authStore.error}</p>
        {/if}

        <button
          type="submit"
          disabled={authStore.isLoading}
          class="btn btn-primary w-full"
        >
          {authStore.isLoading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      {#if signin.hint}
        <p class="mt-6 rounded-md bg-kb-surface px-3 py-2 text-xs text-kb-text-muted">{signin.hint}</p>
      {/if}
    </div>
  </div>
{/if}
